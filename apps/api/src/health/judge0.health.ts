import { Injectable, Logger } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { AppConfigService } from '../config/config.service';
import { isBreaking, languageDrift, type LanguageDrift } from '../execution/judge0.status';

/// Long enough that a health poll every few seconds does not re-read the
/// language table, short enough that a Judge0 upgrade is noticed within minutes.
const LANGUAGE_CACHE_MS = 5 * 60_000;

@Injectable()
export class Judge0HealthIndicator {
  private readonly logger = new Logger(Judge0HealthIndicator.name);

  private languageCache: {
    state: { breaking: LanguageDrift[]; versionChanges: LanguageDrift[] };
    until: number;
  } | null = null;

  constructor(
    private readonly config: AppConfigService,
    private readonly indicator: HealthIndicatorService,
  ) {}

  async check() {
    const check = this.indicator.check('judge0');

    try {
      // /about only proves the web tier is answering. /workers reads the queue
      // from Judge0's own Redis, which is what submission creation depends on —
      // without it the probe reports healthy while no code can actually run.
      const [about, workers] = await Promise.all([
        this.request('/about'),
        this.request('/workers'),
      ]);

      if (!about.ok) {
        return check.down({ reason: 'api unreachable', httpStatus: about.status });
      }

      if (!workers.ok) {
        return check.down({
          reason: 'queue backend unavailable — submissions cannot be graded',
          httpStatus: workers.status,
        });
      }

      const info = (await about.json().catch(() => ({}))) as { version?: string };

      const languages = await this.languageState();

      if (languages.breaking.length > 0) {
        // No submission in any affected language can be graded, so this is an
        // outage even though /about and /workers are both answering. It is the
        // failure the old setup could not see: Judge0 looks healthy, and every
        // submission fails with a compilation error nobody can explain.
        return check.down({
          reason: 'language ids no longer match the Judge0 instance',
          version: info.version,
          languages: languages.breaking,
        });
      }

      return check.up({
        version: info.version,
        // Present only when a runtime version moved under us. Code still runs,
        // so this is not an outage — but the question bank is written against
        // specific versions, so it should not be invisible either.
        ...(languages.versionChanges.length > 0
          ? { languageVersionChanges: languages.versionChanges }
          : {}),
      });
    } catch (error) {
      // The real message names hosts and ports ("connect ECONNREFUSED
      // 10.0.1.5:5432"). /health is public and unauthenticated, so it says
      // only that the dependency is down; the detail goes to the log.
      this.logger.warn(`Health check failed: ${(error as Error).message}`);
      return check.down({ message: 'unreachable' });
    }
  }

  /// The language-id comparison, cached.
  ///
  /// An instance's language table only changes when the container is replaced,
  /// so re-reading 47 entries on every health poll would be waste. But it is
  /// cached with a TTL rather than once: Judge0 can be upgraded while the API
  /// stays up, and a verdict memoized forever would hide exactly the event this
  /// check exists to catch.
  ///
  /// A failed fetch does not cache. The surrounding try/catch reports the
  /// dependency as unreachable, which is the honest answer, and the next poll
  /// retries rather than inheriting a stale verdict.
  private async languageState(): Promise<{
    breaking: LanguageDrift[];
    versionChanges: LanguageDrift[];
  }> {
    if (this.languageCache && Date.now() < this.languageCache.until) {
      return this.languageCache.state;
    }

    const response = await this.request('/languages');
    if (!response.ok) {
      // Not cached, and not fatal on its own: /about and /workers already
      // passed, so the instance is up. Report no drift rather than inventing a
      // verdict from a response we did not get.
      this.logger.warn(`Could not read /languages (HTTP ${response.status})`);
      return { breaking: [], versionChanges: [] };
    }

    const live = (await response.json()) as { id: number; name: string }[];
    const drift = languageDrift(live);

    const state = {
      breaking: drift.filter(isBreaking),
      versionChanges: drift.filter((d) => !isBreaking(d)),
    };

    for (const entry of state.breaking) {
      this.logger.error(
        `Judge0 language id ${entry.id} (${entry.language}) expected "${entry.expected}" ` +
          `but the instance reports ${entry.actual ? `"${entry.actual}"` : 'no such id'}. ` +
          'Submissions in this language cannot be graded. Re-derive LANGUAGE_IDS ' +
          'in execution/judge0.status.ts against GET /languages.',
      );
    }

    this.languageCache = { state, until: Date.now() + LANGUAGE_CACHE_MS };
    return state;
  }

  private request(path: string): Promise<Response> {
    return fetch(`${this.config.get('JUDGE0_URL')}${path}`, {
      headers: { 'X-Auth-Token': this.config.get('JUDGE0_TOKEN') },
      signal: AbortSignal.timeout(3000),
    });
  }
}
