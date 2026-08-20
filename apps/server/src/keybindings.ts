/**
 * Keybindings - Keybinding configuration service definitions.
 *
 * Owns parsing, validation, profile resolution, and persistence of the user's
 * keybinding configuration.
 *
 * `keybindings.json` holds a profile selection, any custom profiles, and the
 * user's own overrides. The defaults are no longer copied into the file: they
 * come from the active profile, so the file only ever contains what the user
 * actually chose. Files written by older builds are a bare array of rules and
 * are migrated on startup.
 *
 * @module Keybindings
 */
import {
  DEFAULT_KEYBINDING_PROFILE_ID,
  isBuiltInKeybindingProfileId,
  KeybindingProfile,
  type KeybindingProfileDescriptor,
  KeybindingProfileId,
  KeybindingRule,
  KeybindingsConfigError,
  KeybindingsFileConfig,
  KeybindingShortcut,
  KeybindingWhenNode,
  MAX_KEYBINDING_PROFILES_COUNT,
  MAX_KEYBINDINGS_COUNT,
  ResolvedKeybindingRule,
  ResolvedKeybindingsConfig,
  type ServerRemoveKeybindingInput,
  type ServerUpsertKeybindingInput,
  type ServerConfigIssue,
} from "@t3tools/contracts";
import * as Cache from "effect/Cache";
import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as SchemaTransformation from "effect/SchemaTransformation";
import * as Ref from "effect/Ref";
import * as Context from "effect/Context";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as Semaphore from "effect/Semaphore";
import * as ServerConfig from "./config.ts";
import { writeFileStringAtomically } from "./atomicWrite.ts";
import { fromJsonStringPretty, fromLenientJson } from "@t3tools/shared/schemaJson";
import {
  DEFAULT_KEYBINDINGS,
  compileResolvedKeybindingRule,
  compileResolvedKeybindingsConfig,
  keybindingProfileDescriptors,
  parseKeybindingShortcut,
  resolveKeybindingProfile,
} from "@t3tools/shared/keybindings";

export {
  DEFAULT_KEYBINDINGS,
  compileResolvedKeybindingRule,
  compileResolvedKeybindingsConfig,
  parseKeybindingShortcut,
};

export const ResolvedKeybindingFromConfig = KeybindingRule.pipe(
  Schema.decodeTo(
    Schema.toType(ResolvedKeybindingRule),
    SchemaTransformation.transformOrFail({
      decode: (rule) =>
        Effect.succeed(compileResolvedKeybindingRule(rule)).pipe(
          Effect.filterOrFail(
            Predicate.isNotNull,
            () =>
              new SchemaIssue.InvalidValue({
                message: "Invalid keybinding rule",
              }),
          ),
          Effect.map((resolved) => resolved),
        ),

      encode: (resolved) =>
        Effect.gen(function* () {
          const key = encodeShortcut(resolved.shortcut);
          if (!key) {
            return yield* Effect.fail(
              new SchemaIssue.InvalidValue({
                message: "Resolved shortcut cannot be encoded to key string",
              }),
            );
          }

          const when = resolved.whenAst ? encodeWhenAst(resolved.whenAst) : undefined;
          return {
            key,
            command: resolved.command,
            when,
          };
        }),
    }),
  ),
);

export const ResolvedKeybindingsFromConfig = Schema.Array(ResolvedKeybindingFromConfig).check(
  Schema.isMaxLength(MAX_KEYBINDINGS_COUNT),
);

function isSameKeybindingRule(left: KeybindingRule, right: KeybindingRule): boolean {
  return (
    left.command === right.command &&
    left.key === right.key &&
    (left.when ?? undefined) === (right.when ?? undefined)
  );
}

function keybindingRuleFromUpsertInput(input: ServerUpsertKeybindingInput): KeybindingRule {
  return input.when === undefined
    ? { key: input.key, command: input.command }
    : { key: input.key, command: input.command, when: input.when };
}

function replaceTargetFromUpsertInput(input: ServerUpsertKeybindingInput): KeybindingRule | null {
  if (!input.replace) return null;
  return input.replace.when === undefined
    ? { key: input.replace.key, command: input.replace.command }
    : { key: input.replace.key, command: input.replace.command, when: input.replace.when };
}

function keybindingRuleFromRemoveInput(input: ServerRemoveKeybindingInput): KeybindingRule {
  return input.when === undefined
    ? { key: input.key, command: input.command }
    : { key: input.key, command: input.command, when: input.when };
}

function encodeShortcut(shortcut: KeybindingShortcut): string | null {
  const modifiers: string[] = [];
  if (shortcut.modKey) modifiers.push("mod");
  if (shortcut.metaKey) modifiers.push("meta");
  if (shortcut.ctrlKey) modifiers.push("ctrl");
  if (shortcut.altKey) modifiers.push("alt");
  if (shortcut.shiftKey) modifiers.push("shift");
  if (!shortcut.key) return null;
  if (shortcut.key !== "+" && shortcut.key.includes("+")) return null;
  const key = shortcut.key === " " ? "space" : shortcut.key;
  return [...modifiers, key].join("+");
}

function encodeWhenAst(node: KeybindingWhenNode): string {
  switch (node.type) {
    case "identifier":
      return node.name;
    case "not":
      return `!(${encodeWhenAst(node.node)})`;
    case "and":
      return `(${encodeWhenAst(node.left)} && ${encodeWhenAst(node.right)})`;
    case "or":
      return `(${encodeWhenAst(node.left)} || ${encodeWhenAst(node.right)})`;
  }
}

const RawJsonValue = fromLenientJson(Schema.Unknown);
const KeybindingsFilePrettyJson = fromJsonStringPretty(KeybindingsFileConfig);
const decodeKeybindingRuleExit = Schema.decodeUnknownExit(KeybindingRule);
const decodeKeybindingProfileExit = Schema.decodeUnknownExit(KeybindingProfile);
const decodeKeybindingProfileIdExit = Schema.decodeUnknownExit(KeybindingProfileId);
const decodeResolvedKeybindingFromConfigExit = Schema.decodeExit(ResolvedKeybindingFromConfig);
const decodeRawJsonValueExit = Schema.decodeUnknownExit(RawJsonValue);
const encodeKeybindingsFilePrettyJson = Schema.encodeEffect(KeybindingsFilePrettyJson);

export interface KeybindingsConfigState {
  readonly keybindings: ResolvedKeybindingsConfig;
  /** The user's own rules, so clients can tell them from profile rules. */
  readonly overrides: ResolvedKeybindingsConfig;
  readonly profiles: ReadonlyArray<KeybindingProfileDescriptor>;
  readonly activeProfileId: string;
  readonly issues: readonly ServerConfigIssue[];
}

export type KeybindingsChangeEvent = KeybindingsConfigState;

/** The user's config, decoded and stripped of anything unusable. */
interface KeybindingsFile {
  readonly profileId: string | null;
  readonly profiles: ReadonlyArray<KeybindingProfile>;
  readonly overrides: ReadonlyArray<KeybindingRule>;
}

interface ParsedKeybindingsFile extends KeybindingsFile {
  readonly issues: readonly ServerConfigIssue[];
  /** True for the pre-profiles bare-array format, which startup migrates. */
  readonly legacy: boolean;
  /**
   * Stable reason the file as a whole could not be read, with no parser detail
   * folded in, so callers that refuse to overwrite it report the same thing
   * every time. Null when the file parsed.
   */
  readonly malformedDetail: string | null;
}

const MALFORMED_NOT_JSON = "expected a JSON object or array";
const MALFORMED_UNKNOWN_SHAPE =
  'expected an object with "profile", "profiles", or "keybindings", or an array of rules';

const EMPTY_FILE: KeybindingsFile = {
  profileId: DEFAULT_KEYBINDING_PROFILE_ID,
  profiles: [],
  overrides: [],
};

function trimIssueMessage(message: string): string {
  const trimmed = message.trim();
  return trimmed.length > 0 ? trimmed : "Invalid keybindings configuration.";
}

function malformedConfigIssue(detail: string): ServerConfigIssue {
  return {
    kind: "keybindings.malformed-config",
    message: trimIssueMessage(detail),
  };
}

function invalidEntryIssue(index: number, detail: string): ServerConfigIssue {
  return {
    kind: "keybindings.invalid-entry",
    index,
    message: trimIssueMessage(detail),
  };
}

/** Resolves a decoded file into what clients dispatch against. */
function configStateFromFile(
  file: KeybindingsFile,
  issues: readonly ServerConfigIssue[],
): KeybindingsConfigState {
  const resolution = resolveKeybindingProfile({
    profileId: file.profileId ?? undefined,
    profiles: file.profiles,
    overrides: file.overrides,
  });
  const resolvedIssues =
    resolution.unresolvedProfileId === null
      ? issues
      : [
          ...issues,
          malformedConfigIssue(
            `Unknown keybinding profile "${resolution.unresolvedProfileId}". Falling back to the default profile.`,
          ),
        ];
  return {
    keybindings: compileResolvedKeybindingsConfig(resolution.keybindings),
    overrides: compileResolvedKeybindingsConfig(file.overrides),
    profiles: keybindingProfileDescriptors(file.profiles),
    activeProfileId: resolution.profileId,
    issues: resolvedIssues,
  };
}

/**
 * Keybindings - Service tag for keybinding configuration operations.
 */
export class Keybindings extends Context.Service<
  Keybindings,
  {
    /**
     * Start the keybindings runtime and attach file watching.
     *
     * Safe to call multiple times. The first successful call establishes the
     * runtime; later calls await the same startup.
     */
    readonly start: Effect.Effect<void, KeybindingsConfigError>;

    /**
     * Await keybindings runtime readiness.
     *
     * Readiness means the config directory exists, the watcher is attached, the
     * startup migration has completed, and the current snapshot has been loaded.
     */
    readonly ready: Effect.Effect<void, KeybindingsConfigError>;

    /**
     * Ensure the on-disk config exists and is in the profile-shaped format,
     * rewriting a pre-profiles bare-array file in place.
     */
    readonly migrateConfigOnStartup: Effect.Effect<void, KeybindingsConfigError>;

    /**
     * Load runtime keybindings state along with non-fatal configuration issues.
     */
    readonly loadConfigState: Effect.Effect<KeybindingsConfigState, KeybindingsConfigError>;

    /**
     * Read the latest keybindings snapshot from cache/disk.
     */
    readonly getSnapshot: Effect.Effect<KeybindingsConfigState, KeybindingsConfigError>;

    /**
     * Stream of keybindings config change events.
     */
    readonly streamChanges: Stream.Stream<KeybindingsChangeEvent>;

    /**
     * Upsert a keybinding override and persist the resulting configuration.
     */
    readonly upsertKeybindingRule: (
      input: ServerUpsertKeybindingInput,
    ) => Effect.Effect<KeybindingsConfigState, KeybindingsConfigError>;

    /**
     * Remove a single persisted override by exact key/command/when match.
     */
    readonly removeKeybindingRule: (
      input: ServerRemoveKeybindingInput,
    ) => Effect.Effect<KeybindingsConfigState, KeybindingsConfigError>;

    /** Switch the active profile. Fails when the profile is not defined. */
    readonly setActiveProfile: (
      profileId: string,
    ) => Effect.Effect<KeybindingsConfigState, KeybindingsConfigError>;

    /** Create or replace a custom profile. Built-in ids are rejected. */
    readonly upsertProfile: (input: {
      readonly profile: KeybindingProfile;
      readonly activate?: boolean | undefined;
    }) => Effect.Effect<KeybindingsConfigState, KeybindingsConfigError>;

    /** Delete a custom profile, falling back to default when it was active. */
    readonly removeProfile: (
      profileId: string,
    ) => Effect.Effect<KeybindingsConfigState, KeybindingsConfigError>;
  }
>()("t3/keybindings") {}

const make = Effect.gen(function* () {
  const { keybindingsConfigPath } = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const writeSemaphore = yield* Semaphore.make(1);
  const resolvedConfigCacheKey = "resolved" as const;
  const changesPubSub = yield* PubSub.unbounded<KeybindingsChangeEvent>();
  const startedRef = yield* Ref.make(false);
  const startedDeferred = yield* Deferred.make<void, KeybindingsConfigError>();
  const watcherScope = yield* Scope.make("sequential");
  yield* Effect.addFinalizer(() => Scope.close(watcherScope, Exit.void));
  const emitChange = (configState: KeybindingsConfigState) =>
    PubSub.publish(changesPubSub, configState).pipe(Effect.asVoid);

  const configError = (detail: string, cause?: unknown) =>
    new KeybindingsConfigError({
      configPath: keybindingsConfigPath,
      detail,
      ...(cause === undefined ? {} : { cause }),
    });

  const readConfigExists = fs
    .exists(keybindingsConfigPath)
    .pipe(Effect.mapError((cause) => configError("failed to access keybindings config", cause)));

  const readRawConfig = fs
    .readFileString(keybindingsConfigPath)
    .pipe(Effect.mapError((cause) => configError("failed to read keybindings config", cause)));

  const decodeRuleEntries = Effect.fn(function* (entries: ReadonlyArray<unknown>) {
    const rules: KeybindingRule[] = [];
    const issues: ServerConfigIssue[] = [];
    for (const [index, entry] of entries.entries()) {
      const decodedRule = decodeKeybindingRuleExit(entry);
      if (decodedRule._tag === "Failure") {
        const detail = Cause.pretty(decodedRule.cause);
        issues.push(invalidEntryIssue(index, detail));
        yield* Effect.logWarning("ignoring invalid keybinding entry", {
          path: keybindingsConfigPath,
          index,
          entry,
          error: detail,
        });
        continue;
      }
      // A rule can decode yet still be uncompilable (bad shortcut, bad `when`).
      const resolvedRule = decodeResolvedKeybindingFromConfigExit(decodedRule.value);
      if (resolvedRule._tag === "Failure") {
        const detail = Cause.pretty(resolvedRule.cause);
        issues.push(invalidEntryIssue(index, detail));
        yield* Effect.logWarning("ignoring invalid keybinding entry", {
          path: keybindingsConfigPath,
          index,
          entry,
          error: detail,
        });
        continue;
      }
      rules.push(decodedRule.value);
    }
    return { rules, issues };
  });

  const decodeProfileEntries = Effect.fn(function* (entries: ReadonlyArray<unknown>) {
    const profiles: KeybindingProfile[] = [];
    const issues: ServerConfigIssue[] = [];
    for (const [index, entry] of entries.entries()) {
      const decoded = decodeKeybindingProfileExit(entry);
      if (decoded._tag === "Failure") {
        const detail = Cause.pretty(decoded.cause);
        issues.push(invalidEntryIssue(index, detail));
        yield* Effect.logWarning("ignoring invalid keybinding profile", {
          path: keybindingsConfigPath,
          index,
          error: detail,
        });
        continue;
      }
      if (isBuiltInKeybindingProfileId(decoded.value.id)) {
        issues.push(
          invalidEntryIssue(index, `"${decoded.value.id}" is a built-in profile id and cannot be redefined.`),
        );
        continue;
      }
      if (profiles.length >= MAX_KEYBINDING_PROFILES_COUNT) {
        issues.push(invalidEntryIssue(index, `More than ${MAX_KEYBINDING_PROFILES_COUNT} profiles defined.`));
        break;
      }
      profiles.push(decoded.value);
    }
    return { profiles, issues };
  });

  const parseFileContents = Effect.fn(function* (
    rawConfig: string,
  ): Effect.fn.Return<ParsedKeybindingsFile> {
    const decoded = decodeRawJsonValueExit(rawConfig);
    if (decoded._tag === "Failure") {
      return {
        ...EMPTY_FILE,
        legacy: false,
        malformedDetail: MALFORMED_NOT_JSON,
        issues: [
          malformedConfigIssue(`${MALFORMED_NOT_JSON} (${Cause.pretty(decoded.cause)})`),
        ],
      };
    }

    const value = decoded.value;
    if (Array.isArray(value)) {
      const { rules, issues } = yield* decodeRuleEntries(value);
      return { ...EMPTY_FILE, overrides: rules, legacy: true, malformedDetail: null, issues };
    }

    if (typeof value !== "object" || value === null) {
      return {
        ...EMPTY_FILE,
        legacy: false,
        malformedDetail: MALFORMED_NOT_JSON,
        issues: [malformedConfigIssue(MALFORMED_NOT_JSON)],
      };
    }

    const record = value as Record<string, unknown>;
    // An object with none of the known keys is not an empty config, it is a
    // file we do not understand — treating it as empty would let the next write
    // silently replace whatever the user actually had in there.
    if (
      record["profile"] === undefined &&
      record["profiles"] === undefined &&
      record["keybindings"] === undefined
    ) {
      return {
        ...EMPTY_FILE,
        legacy: false,
        malformedDetail: MALFORMED_UNKNOWN_SHAPE,
        issues: [malformedConfigIssue(MALFORMED_UNKNOWN_SHAPE)],
      };
    }

    const issues: ServerConfigIssue[] = [];

    let profileId: string | null = null;
    if (record["profile"] !== undefined) {
      const decodedId = decodeKeybindingProfileIdExit(record["profile"]);
      if (decodedId._tag === "Failure") {
        issues.push(malformedConfigIssue(`invalid "profile" (${Cause.pretty(decodedId.cause)})`));
      } else {
        profileId = decodedId.value;
      }
    }

    let profiles: ReadonlyArray<KeybindingProfile> = [];
    const rawProfiles = record["profiles"];
    if (rawProfiles !== undefined) {
      if (!Array.isArray(rawProfiles)) {
        issues.push(malformedConfigIssue('expected "profiles" to be an array'));
      } else {
        const decodedProfiles = yield* decodeProfileEntries(rawProfiles);
        profiles = decodedProfiles.profiles;
        issues.push(...decodedProfiles.issues);
      }
    }

    let overrides: ReadonlyArray<KeybindingRule> = [];
    const rawOverrides = record["keybindings"];
    if (rawOverrides !== undefined) {
      if (!Array.isArray(rawOverrides)) {
        issues.push(malformedConfigIssue('expected "keybindings" to be an array'));
      } else {
        const decodedRules = yield* decodeRuleEntries(rawOverrides);
        overrides = decodedRules.rules;
        issues.push(...decodedRules.issues);
      }
    }

    return { profileId, profiles, overrides, legacy: false, malformedDetail: null, issues };
  });

  const readFile = Effect.fn(function* (): Effect.fn.Return<
    ParsedKeybindingsFile,
    KeybindingsConfigError
  > {
    if (!(yield* readConfigExists)) {
      return { ...EMPTY_FILE, legacy: false, malformedDetail: null, issues: [] };
    }
    return yield* parseFileContents(yield* readRawConfig);
  });

  const writeConfigAtomically = (file: KeybindingsFile) =>
    encodeKeybindingsFilePrettyJson({
      profile: file.profileId ?? DEFAULT_KEYBINDING_PROFILE_ID,
      profiles: file.profiles,
      keybindings: file.overrides.slice(-MAX_KEYBINDINGS_COUNT),
    }).pipe(
      Effect.map((encoded) => `${encoded}\n`),
      Effect.flatMap((encoded) =>
        writeFileStringAtomically({
          filePath: keybindingsConfigPath,
          contents: encoded,
        }).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.provideService(Path.Path, path),
        ),
      ),
      Effect.mapError((cause) => configError("failed to write keybindings config", cause)),
    );

  const loadConfigStateFromDisk = readFile().pipe(
    Effect.map((parsed) => configStateFromFile(parsed, parsed.issues)),
  );

  const resolvedConfigCache = yield* Cache.make<
    typeof resolvedConfigCacheKey,
    KeybindingsConfigState,
    KeybindingsConfigError
  >({
    capacity: 1,
    lookup: () => loadConfigStateFromDisk,
  });

  const loadConfigStateFromCacheOrDisk = Cache.get(resolvedConfigCache, resolvedConfigCacheKey);

  const revalidateAndEmit = writeSemaphore.withPermits(1)(
    Effect.gen(function* () {
      yield* Cache.invalidate(resolvedConfigCache, resolvedConfigCacheKey);
      const configState = yield* loadConfigStateFromCacheOrDisk;
      yield* emitChange(configState);
    }),
  );

  /** Persists a file, refreshes the cache, and notifies subscribers. */
  const commitFile = Effect.fn(function* (file: KeybindingsFile) {
    yield* writeConfigAtomically(file);
    const configState = configStateFromFile(file, []);
    yield* Cache.set(resolvedConfigCache, resolvedConfigCacheKey, configState);
    yield* emitChange(configState);
    return configState;
  });

  const mutate = (
    update: (file: ParsedKeybindingsFile) => Effect.Effect<KeybindingsFile, KeybindingsConfigError>,
  ) =>
    writeSemaphore.withPermits(1)(
      Effect.gen(function* () {
        const file = yield* readFile();
        // A file we could not parse is a file we must not rewrite: persisting
        // our empty interpretation of it would silently discard the user's
        // config. Individual bad entries are still tolerated and dropped.
        if (file.malformedDetail !== null) {
          return yield* Effect.fail(configError(file.malformedDetail));
        }
        return yield* commitFile(yield* update(file));
      }),
    );

  const knowsProfile = (file: KeybindingsFile, profileId: string) =>
    isBuiltInKeybindingProfileId(profileId) ||
    file.profiles.some((profile) => profile.id === profileId);

  const migrateConfigOnStartup = writeSemaphore.withPermits(1)(
    Effect.gen(function* () {
      if (!(yield* readConfigExists)) {
        yield* writeConfigAtomically(EMPTY_FILE);
        yield* Cache.invalidate(resolvedConfigCache, resolvedConfigCacheKey);
        return;
      }

      const parsed = yield* parseFileContents(yield* readRawConfig);
      if (!parsed.legacy) {
        yield* Cache.invalidate(resolvedConfigCache, resolvedConfigCacheKey);
        return;
      }

      // Older builds copied every default rule into the file, so anything that
      // still matches a default is not a user choice — the active profile now
      // supplies it. What is left is exactly what the user changed.
      const overrides = parsed.overrides.filter(
        (rule) => !DEFAULT_KEYBINDINGS.some((defaultRule) => isSameKeybindingRule(defaultRule, rule)),
      );
      yield* Effect.logInfo("migrating keybindings config to the profile format", {
        path: keybindingsConfigPath,
        retainedOverrides: overrides.length,
        discardedDefaults: parsed.overrides.length - overrides.length,
      });
      yield* writeConfigAtomically({ ...EMPTY_FILE, overrides });
      yield* Cache.invalidate(resolvedConfigCache, resolvedConfigCacheKey);
    }),
  );

  const startWatcher = Effect.gen(function* () {
    const keybindingsConfigDir = path.dirname(keybindingsConfigPath);
    const keybindingsConfigFile = path.basename(keybindingsConfigPath);
    const keybindingsConfigPathResolved = path.resolve(keybindingsConfigPath);

    yield* fs
      .makeDirectory(keybindingsConfigDir, { recursive: true })
      .pipe(
        Effect.mapError((cause) =>
          configError("failed to prepare keybindings config directory", cause),
        ),
      );

    const revalidateAndEmitSafely = revalidateAndEmit.pipe(Effect.ignoreCause({ log: true }));

    // Debounce watch events so the file is fully written before we read it.
    // Editors emit multiple events per save (truncate, write, rename) and
    // `fs.watch` can fire before the content has been flushed to disk.
    const debouncedKeybindingsEvents = fs.watch(keybindingsConfigDir).pipe(
      Stream.filter((event) => {
        return (
          event.path === keybindingsConfigFile ||
          event.path === keybindingsConfigPath ||
          path.resolve(keybindingsConfigDir, event.path) === keybindingsConfigPathResolved
        );
      }),
      Stream.debounce(Duration.millis(100)),
    );

    yield* Stream.runForEach(debouncedKeybindingsEvents, () => revalidateAndEmitSafely).pipe(
      Effect.ignoreCause({ log: true }),
      Effect.forkIn(watcherScope),
      Effect.asVoid,
    );
  });

  const start = Effect.gen(function* () {
    const alreadyStarted = yield* Ref.get(startedRef);
    if (alreadyStarted) {
      return yield* Deferred.await(startedDeferred);
    }

    yield* Ref.set(startedRef, true);
    const startup = Effect.gen(function* () {
      yield* startWatcher;
      yield* migrateConfigOnStartup;
      yield* Cache.invalidate(resolvedConfigCache, resolvedConfigCacheKey);
      yield* loadConfigStateFromCacheOrDisk;
    });

    const startupExit = yield* Effect.exit(startup);
    if (startupExit._tag === "Failure") {
      yield* Deferred.failCause(startedDeferred, startupExit.cause).pipe(Effect.orDie);
      return yield* Effect.failCause(startupExit.cause);
    }

    yield* Deferred.succeed(startedDeferred, undefined).pipe(Effect.orDie);
  });

  return {
    start,
    ready: Deferred.await(startedDeferred),
    migrateConfigOnStartup,
    loadConfigState: loadConfigStateFromCacheOrDisk,
    getSnapshot: loadConfigStateFromCacheOrDisk,
    get streamChanges() {
      return Stream.fromPubSub(changesPubSub);
    },
    upsertKeybindingRule: (input) =>
      mutate((file) =>
        Effect.gen(function* () {
          const rule = keybindingRuleFromUpsertInput(input);
          const replaceTarget = replaceTargetFromUpsertInput(input);
          const nextOverrides = [
            ...file.overrides.filter((entry) => {
              if (replaceTarget && isSameKeybindingRule(entry, replaceTarget)) return false;
              return !isSameKeybindingRule(entry, rule);
            }),
            rule,
          ];
          if (nextOverrides.length > MAX_KEYBINDINGS_COUNT) {
            yield* Effect.logWarning("truncating keybindings config to max entries", {
              path: keybindingsConfigPath,
              maxEntries: MAX_KEYBINDINGS_COUNT,
            });
          }
          return { ...file, overrides: nextOverrides.slice(-MAX_KEYBINDINGS_COUNT) };
        }),
      ),
    removeKeybindingRule: (input) =>
      mutate((file) => {
        const target = keybindingRuleFromRemoveInput(input);
        return Effect.succeed({
          ...file,
          overrides: file.overrides.filter((entry) => !isSameKeybindingRule(entry, target)),
        });
      }),
    setActiveProfile: (profileId) =>
      mutate((file) =>
        knowsProfile(file, profileId)
          ? Effect.succeed({ ...file, profileId })
          : Effect.fail(configError(`unknown keybinding profile "${profileId}"`)),
      ),
    upsertProfile: ({ profile, activate }) =>
      mutate((file) => {
        if (isBuiltInKeybindingProfileId(profile.id)) {
          return Effect.fail(
            configError(`"${profile.id}" is a built-in profile and cannot be replaced`),
          );
        }
        const existing = file.profiles.some((entry) => entry.id === profile.id);
        if (!existing && file.profiles.length >= MAX_KEYBINDING_PROFILES_COUNT) {
          return Effect.fail(
            configError(`cannot define more than ${MAX_KEYBINDING_PROFILES_COUNT} profiles`),
          );
        }
        const profiles = existing
          ? file.profiles.map((entry) => (entry.id === profile.id ? profile : entry))
          : [...file.profiles, profile];
        return Effect.succeed({
          ...file,
          profiles,
          ...(activate === true ? { profileId: profile.id } : {}),
        });
      }),
    removeProfile: (profileId) =>
      mutate((file) => {
        if (isBuiltInKeybindingProfileId(profileId)) {
          return Effect.fail(configError(`"${profileId}" is a built-in profile and cannot be removed`));
        }
        const profiles = file.profiles.filter((entry) => entry.id !== profileId);
        if (profiles.length === file.profiles.length) {
          return Effect.fail(configError(`unknown keybinding profile "${profileId}"`));
        }
        return Effect.succeed({
          ...file,
          profiles,
          // Deleting the active profile must not leave the config pointing at
          // something that no longer exists.
          ...(file.profileId === profileId ? { profileId: DEFAULT_KEYBINDING_PROFILE_ID } : {}),
        });
      }),
  } satisfies Keybindings["Service"];
});

export const layer = Layer.effect(Keybindings, make);

