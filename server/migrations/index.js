const crypto = require('node:crypto');

const MIGRATION_TABLE = 'app_schema_migrations';
const MIGRATION_LOCK_KEY = 804651239;
// Hosted databases have recorded these migrations before their source was
// finalized. Accept only listed fingerprints paired with this exact,
// line-ending-normalized revision. Any other edit still fails closed.
const HISTORICAL_FINGERPRINTS = Object.freeze({
  '202610120001': {
    name: 'core_schema',
    applied: [
      '510e97a03e7a71f55b55055336de1e859bfd2dc60faa8fed4f950837ee7ab36a',
      'a32e43374eb674f64f68a96fe73264c347cde9fab53ee618b0566b9887baa4ed',
    ],
    current: 'e9c63aa7fef1f126ee6a5d1dd3f0859e71507b8e20759cda276409b26e4d0498',
  },
  '202610120002': {
    name: 'application_schema',
    applied: '8c9265911bc8d2dadbade7190308d2ec791af3e441def0b2b480715ce09ea895',
    current: 'd8dc162c488575994f322131575bb72190fe8ee8770843fa099d2241467c86cc',
  },
  '202610280001': {
    name: 'mini_game_choices',
    applied: ['45554aae5d9caff4c86c5fc7c02e525624971878221426e20d50700e3fae179c'],
    current: '7f706013ea1db6914d16464e567d14a98fde49a138db8b9192340d2dbd76da15',
  },
});

// Exact applied migrations present in the Supabase project used by this app.
// They are not part of this branch's migration list. Accept only these exact
// version/name/checksum triples; any unlisted or altered migration still
// blocks startup.
const COMPATIBLE_EXTERNAL_FINGERPRINTS = Object.freeze({
  '202610260001': {
    name: 'arcade_receipt_achievement_rewards',
    checksum: '6f2f2ae51adf62549070a3a5922002677143b3d7ed809fc0670f5727984e44e5',
  },
  '202610260002': {
    name: 'achievements_easy_difficulty',
    checksum: 'c3197605dc1fcb34bcaebad49a524cf56778124e28691b17127bdcbc4d6db227',
  },
  '202610260003': {
    name: 'arcade_round_kinds',
    checksum: 'a3388b5cb97183e4aeb5018e5e4860397b84692c4325e859543a0073d54a3d54',
  },
  '202610260004': {
    name: 'arcade_spectator_guesses',
    checksum: '4c1a9722caf4c59bae4328518ecac4e470176e21d40b57cf08bd7c58a1739384',
  },
  '202610270001': {
    name: 'arcade_guess_payouts',
    checksum: '232e08655c4fdbf4866489e6826a8a3a8feb27d9eee2363e83744ca8fd9f3f38',
  },
  '202611090001': {
    name: 'schema_cleanup_report_review',
    checksum: '6b039477a99fc83cfc7a471afbcc78cd9ef3f3801464ba5cdccc5aa8373d95df',
  },
  '202611160001': {
    name: 'competitive_generated_pool',
    checksum: '18de8bd68add2fd9596ea865d55b88146e856827c930f0a6d2694c58cceabf82',
  },
  '202611170001': {
    name: 'cosmetic_prices_sets_and_rewards',
    checksum: 'eeeeb3f7b37f97d662c8f1ee41fbdd6fb756d77033d13fc084960d697e354a89',
  },
  '202611170002': {
    name: 'classic_set_click_effects',
    checksum: '0d4c06e08d8ed8d4cf65549eab2b67dfbdefceb273e7cdab78ab4f810426c306',
  },
  '202611170003': {
    name: 'forest_theme_artwork',
    checksum: '1edd14c21c68366fda7707eb799684cf1e70cae7a8c1b593d3d46f94f0ec15b2',
  },
  '202611170004': {
    name: 'theme_artwork_ocean_monster_winter_space',
    checksum: 'f4868259fab4c340c049927de15ef13e9a9fd7102cd6bb1d8406ae9d940441c5',
  },
  '202611170005': {
    name: 'theme_artwork_sakura_cyber_pixel_lantern',
    checksum: '37fb393fa5df8fad58d5bac888d6639a616497f1b3a6769a331a574dde09d536',
  },
  '202611170006': {
    name: 'level_curve_total_xp',
    checksum: '29d90ad95520b8725041753703583daab5339df47b73f15189d94d8034792bbf',
  },
  '202611170007': {
    name: 'level_reward_achievements',
    checksum: '5756aa1a32ff8b3f7aeb8d0950983155c49dbca49d311e80de4429c5c9112410',
  },
  '202611180001': {
    name: 'level_sync_with_xp',
    checksum: 'bc3f7b9271e5579001904c9f0a14b12697b064c4dcc1270923bd4fc89670a4c7',
  },
  '202611180002': {
    name: 'english_names_for_thai_only_content',
    checksum: 'e9ef563b8942fdf65bdbf3ffbb5f9ba2f65a00fdb55d4c2dad33aa8d74daeddf',
  },
});

const assertMigrationsReady = (status) => {
  if (status.ready) return;
  const reasons = [];
  if (status.pendingVersions?.length) {
    reasons.push(`Pending database migrations: ${status.pendingVersions.join(', ')}`);
  }
  if (status.incompatibleVersions?.length) {
    reasons.push(`Database contains migration versions unknown to this server: ${status.incompatibleVersions.join(', ')}`);
  }
  throw new Error(reasons.join('; ') || 'Database migrations are incomplete');
};

const defineMigration = ({ version, name, signature, up }) => {
  if (!/^\d{12,20}$/.test(String(version || ''))) {
    throw new Error(`Invalid migration version: ${version}`);
  }
  if (!/^[a-z][a-z0-9_]*$/.test(String(name || ''))) {
    throw new Error(`Invalid migration name: ${name}`);
  }
  if (typeof up !== 'function') {
    throw new Error(`Migration ${version} must provide an up function`);
  }

  const checksum = crypto
    .createHash('sha256')
    .update(`${version}\0${name}\0${String(signature || '').replace(/\r\n?/g, '\n')}`)
    .digest('hex');

  return Object.freeze({ version: String(version), name, checksum, up });
};

const validateMigrations = (migrations) => {
  const ordered = [...migrations].sort((a, b) => a.version.localeCompare(b.version));
  const versions = new Set();
  for (const migration of ordered) {
    if (versions.has(migration.version)) {
      throw new Error(`Duplicate migration version: ${migration.version}`);
    }
    versions.add(migration.version);
  }
  return ordered;
};

const ensureMigrationTable = async (db) => {
  await db.query(`
    CREATE TABLE IF NOT EXISTS ${MIGRATION_TABLE} (
      version VARCHAR(20) PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      checksum VARCHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
};

const readAppliedMigrations = async (db) => {
  const [rows] = await db.query(`
    SELECT version, name, checksum
    FROM ${MIGRATION_TABLE}
    ORDER BY version ASC
  `);
  return new Map(rows.map((row) => [String(row.version), row]));
};

const assertMigrationMatches = (migration, applied) => {
  if (!applied) return;
  const historical = HISTORICAL_FINGERPRINTS[migration.version];
  const knownEarlierRevision = historical
    && migration.name === historical.name
    && applied.name === historical.name
    && historical.applied.includes(applied.checksum)
    && migration.checksum === historical.current;
  if (!knownEarlierRevision && (applied.name !== migration.name || applied.checksum !== migration.checksum)) {
    throw new Error(
      `Applied migration ${migration.version} differs from the repository; create a new migration instead of editing it`,
    );
  }
};

const runMigrations = async (db, migrations, options = {}) => {
  const ordered = validateMigrations(migrations);

  for (const migration of ordered) {
    await db.transaction(async () => {
      await db.query('SELECT pg_advisory_xact_lock(?) AS locked', [MIGRATION_LOCK_KEY]);
      await ensureMigrationTable(db);
      const applied = await readAppliedMigrations(db);
      const existing = applied.get(migration.version);
      assertMigrationMatches(migration, existing);
      if (existing) return;

      await migration.up();
      await db.query(
        `INSERT INTO ${MIGRATION_TABLE} (version, name, checksum) VALUES (?, ?, ?)`,
        [migration.version, migration.name, migration.checksum],
      );
    });
  }

  return getMigrationStatus(db, ordered, options);
};

const getMigrationStatus = async (db, migrations, { allowNewer = false } = {}) => {
  const ordered = validateMigrations(migrations);
  let applied;
  try {
    applied = await readAppliedMigrations(db);
  } catch (error) {
    // Readiness must remain read-only. A missing metadata table means the
    // migrations have not run yet; the migration runner is the only code that
    // may create it.
    if (error?.code !== '42P01') throw error;
    applied = new Map();
  }

  for (const migration of ordered) {
    assertMigrationMatches(migration, applied.get(migration.version));
  }

  const pendingVersions = ordered
    .filter((migration) => !applied.has(migration.version))
    .map((migration) => migration.version);
  const appliedVersions = [...applied.keys()].sort();
  const knownVersions = new Set(ordered.map((migration) => migration.version));
  const incompatibleVersions = appliedVersions.filter((version) => {
    if (knownVersions.has(version)) return false;
    const compatible = COMPATIBLE_EXTERNAL_FINGERPRINTS[version];
    const row = applied.get(version);
    return !compatible || row.name !== compatible.name || row.checksum !== compatible.checksum;
  });

  return {
    ready: pendingVersions.length === 0 && (allowNewer || incompatibleVersions.length === 0),
    currentVersion: appliedVersions.at(-1) || null,
    requiredVersion: ordered.at(-1)?.version || null,
    pendingVersions,
    ...(incompatibleVersions.length > 0 ? { incompatibleVersions } : {}),
  };
};

module.exports = {
  MIGRATION_TABLE,
  assertMigrationsReady,
  defineMigration,
  getMigrationStatus,
  runMigrations,
};
