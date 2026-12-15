const { defineMigration } = require('./index');
const {
  SURVEY_ORDER_COMPATIBILITY_VERSION,
  SURVEY_OPTIONS_ORDER_COMPATIBILITY_VERSION,
  ACHIEVEMENT_EASY_DIFFICULTY_VERSION,
  ARCADE_TIEBREAK_VERSION,
  ARCADE_ACHIEVEMENT_REWARDS_VERSION,
  ARCADE_GUESS_PAYOUTS_VERSION,
  ARCADE_QUALITY_BREAKDOWN_VERSION,
  ARCADE_ROUND_KINDS_VERSION,
  ARCADE_SPECTATORS_VERSION,
  APPLICATION_SCHEMA_VERSION,
  AUTH_PROVISIONING_VERSION,
  COMPETITIVE_POOL_VERSION,
  COSMETICS_REFRESH_VERSION,
  CLASSIC_SET_EFFECTS_VERSION,
  FOREST_ARTWORK_VERSION,
  THEME_ARTWORK_VERSION,
  THEME_ARTWORK_CLASSIC_VERSION,
  LEVEL_CURVE_VERSION,
  LEVEL_REWARDS_VERSION,
  LEVEL_SYNC_VERSION,
  ARCANE_SET_VERSION,
  ARCANE_ARTWORK_VERSION,
  ARCANE_DESCRIPTION_VERSION,
  CORE_SCHEMA_VERSION,
  DATA_API_SECURITY_VERSION,
  ENGLISH_NAMES_VERSION,
  AI_TASK_LANG_VERSION,
  BILINGUAL_FEEDBACK_VERSION,
  CONTENT_EN_VERSION,
  MINI_GAME_STARTERS_VERSION,
  PLACEMENT_BASIC_VERSION,
  FIRST_LESSON_ACHIEVEMENT_VERSION,
  HEART_CURSOR_NAME_VERSION,
  LESSON_CODE_FILES_VERSION,
  LESSON_SLIDE_FILES_EN_VERSION,
  RANDOMIZED_LESSON_QUIZ_VERSION,
  TWO_STAGE_RANDOM_QUIZ_VERSION,
  PICTURE_PUZZLES_VERSION,
  PICTURE_CREATIONS_VERSION,
  PICTURE_CREATIONS_BY_PLAYERS_VERSION,
  PROBLEM_ENGLISH_VERSION,
  RLS_EVERY_TABLE_VERSION,
  INVOKER_VIEWS_VERSION,
  MINI_GAME_CHOICES_VERSION,
  SCHEMA_CLEANUP_VERSION,
  TUTORIALS_SEEN_VERSION,
} = require('./versions');

const signatureFor = (up, supplemental = '') => [
  up.toString(),
  String(supplemental || ''),
].join('\n-- migration dependency --\n');

const createCoreSchemaMigration = (up, signature) => defineMigration({
  version: CORE_SCHEMA_VERSION,
  name: 'core_schema',
  signature: signatureFor(up, signature),
  up,
});

const createApplicationSchemaMigration = (up, signature) => defineMigration({
  version: APPLICATION_SCHEMA_VERSION,
  name: 'application_schema',
  signature: signatureFor(up, signature),
  up,
});

const createDataApiSecurityMigration = (up, signature) => defineMigration({
  version: DATA_API_SECURITY_VERSION,
  name: 'restrict_supabase_data_api',
  signature: signatureFor(up, signature),
  up,
});

const createAuthProvisioningMigration = (up, signature) => defineMigration({
  version: AUTH_PROVISIONING_VERSION,
  name: 'auth_provisioning_reconciliation',
  signature: signatureFor(up, signature),
  up,
});

const createTutorialsSeenMigration = (up, signature) => defineMigration({
  version: TUTORIALS_SEEN_VERSION,
  name: 'users_tutorials_seen',
  signature: signatureFor(up, signature),
  up,
});

const createArcadeQualityBreakdownMigration = (up, signature) => defineMigration({
  version: ARCADE_QUALITY_BREAKDOWN_VERSION,
  name: 'arcade_round_history_quality_breakdown',
  signature: signatureFor(up, signature),
  up,
});

const createArcadeAchievementRewardsMigration = (up, signature) => defineMigration({
  version: ARCADE_ACHIEVEMENT_REWARDS_VERSION,
  name: 'arcade_receipt_achievement_rewards',
  signature: signatureFor(up, signature),
  up,
});

const createAchievementEasyDifficultyMigration = (up, signature) => defineMigration({
  version: ACHIEVEMENT_EASY_DIFFICULTY_VERSION,
  name: 'achievements_easy_difficulty',
  signature: signatureFor(up, signature),
  up,
});

const createArcadeRoundKindsMigration = (up, signature) => defineMigration({
  version: ARCADE_ROUND_KINDS_VERSION,
  name: 'arcade_round_kinds',
  signature: signatureFor(up, signature),
  up,
});

const createArcadeSpectatorsMigration = (up, signature) => defineMigration({
  version: ARCADE_SPECTATORS_VERSION,
  name: 'arcade_spectator_guesses',
  signature: signatureFor(up, signature),
  up,
});

const createArcadeGuessPayoutsMigration = (up, signature) => defineMigration({
  version: ARCADE_GUESS_PAYOUTS_VERSION,
  name: 'arcade_guess_payouts',
  signature: signatureFor(up, signature),
  up,
});

const createMiniGameChoicesMigration = (up, signature) => defineMigration({
  version: MINI_GAME_CHOICES_VERSION,
  name: 'mini_game_choices',
  signature: signatureFor(up, signature),
  up,
});

const createSchemaCleanupMigration = (up, signature) => defineMigration({
  version: SCHEMA_CLEANUP_VERSION,
  name: 'schema_cleanup_report_review',
  signature: signatureFor(up, signature),
  up,
});

const createCompetitivePoolMigration = (up, signature) => defineMigration({
  version: COMPETITIVE_POOL_VERSION,
  name: 'competitive_generated_pool',
  signature: signatureFor(up, signature),
  up,
});

const createCosmeticsRefreshMigration = (up, signature) => defineMigration({
  version: COSMETICS_REFRESH_VERSION,
  name: 'cosmetic_prices_sets_and_rewards',
  signature: signatureFor(up, signature),
  up,
});

const createClassicSetEffectsMigration = (up, signature) => defineMigration({
  version: CLASSIC_SET_EFFECTS_VERSION,
  name: 'classic_set_click_effects',
  signature: signatureFor(up, signature),
  up,
});

const createForestArtworkMigration = (up, signature) => defineMigration({
  version: FOREST_ARTWORK_VERSION,
  name: 'forest_theme_artwork',
  signature: signatureFor(up, signature),
  up,
});

const createThemeArtworkMigration = (up, signature) => defineMigration({
  version: THEME_ARTWORK_VERSION,
  name: 'theme_artwork_ocean_monster_winter_space',
  signature: signatureFor(up, signature),
  up,
});

const createThemeArtworkClassicMigration = (up, signature) => defineMigration({
  version: THEME_ARTWORK_CLASSIC_VERSION,
  name: 'theme_artwork_sakura_cyber_pixel_lantern',
  signature: signatureFor(up, signature),
  up,
});

const createLevelCurveMigration = (up, signature) => defineMigration({
  version: LEVEL_CURVE_VERSION,
  name: 'level_curve_total_xp',
  signature: signatureFor(up, signature),
  up,
});

const createLevelRewardsMigration = (up, signature) => defineMigration({
  version: LEVEL_REWARDS_VERSION,
  name: 'level_reward_achievements',
  signature: signatureFor(up, signature),
  up,
});

const createLevelSyncMigration = (up, signature) => defineMigration({
  version: LEVEL_SYNC_VERSION,
  name: 'level_sync_with_xp',
  signature: signatureFor(up, signature),
  up,
});

const createEnglishNamesMigration = (up, signature) => defineMigration({
  version: ENGLISH_NAMES_VERSION,
  name: 'english_names_for_thai_only_content',
  signature: signatureFor(up, signature),
  up,
});

const createArcaneSetMigration = (up, signature) => defineMigration({
  version: ARCANE_SET_VERSION,
  name: 'arcane_realm_set',
  signature: signatureFor(up, signature),
  up,
});

const createAiTaskLangMigration = (up, signature) => defineMigration({
  version: AI_TASK_LANG_VERSION,
  name: 'ai_task_language',
  signature: signatureFor(up, signature),
  up,
});

const createArcaneArtworkMigration = (up, signature) => defineMigration({
  version: ARCANE_ARTWORK_VERSION,
  name: 'arcane_theme_artwork',
  signature: signatureFor(up, signature),
  up,
});

const createBilingualFeedbackMigration = (up, signature) => defineMigration({
  version: BILINGUAL_FEEDBACK_VERSION,
  name: 'bilingual_feedback_and_mail',
  signature: signatureFor(up, signature),
  up,
});

const createArcaneDescriptionMigration = (up, signature) => defineMigration({
  version: ARCANE_DESCRIPTION_VERSION,
  name: 'arcane_set_description',
  signature: signatureFor(up, signature),
  up,
});

const createContentEnMigration = (up, signature) => defineMigration({
  version: CONTENT_EN_VERSION,
  name: 'content_in_english',
  signature: signatureFor(up, signature),
  up,
});

const createMiniGameStartersMigration = (up, signature) => defineMigration({
  version: MINI_GAME_STARTERS_VERSION,
  name: 'mini_game_starters_not_the_answer',
  signature: signatureFor(up, signature),
  up,
});

const createPlacementBasicMigration = (up, signature) => defineMigration({
  version: PLACEMENT_BASIC_VERSION,
  name: 'placement_basic_test_and_lesson_unlock',
  signature: signatureFor(up, signature),
  up,
});

const createFirstLessonAchievementMigration = (up, signature) => defineMigration({
  version: FIRST_LESSON_ACHIEVEMENT_VERSION,
  name: 'first_lesson_achievement_description',
  signature: signatureFor(up, signature),
  up,
});

const createHeartCursorNameMigration = (up, signature) => defineMigration({
  version: HEART_CURSOR_NAME_VERSION,
  name: 'heart_cursor_thai_name',
  signature: signatureFor(up, signature),
  up,
});

const createLessonCodeFilesMigration = (up, signature) => defineMigration({
  version: LESSON_CODE_FILES_VERSION,
  name: 'lesson_code_files',
  signature: signatureFor(up, signature),
  up,
});

const createLessonSlideFilesEnMigration = (up, signature) => defineMigration({
  version: LESSON_SLIDE_FILES_EN_VERSION,
  name: 'lesson_slide_files_en',
  signature: signatureFor(up, signature),
  up,
});

const createRandomizedLessonQuizMigration = (up, signature) => defineMigration({
  version: RANDOMIZED_LESSON_QUIZ_VERSION,
  name: 'randomized_lesson_quiz_bank',
  signature: signatureFor(up, signature),
  up,
});

const createTwoStageRandomQuizMigration = (up, signature) => defineMigration({
  version: TWO_STAGE_RANDOM_QUIZ_VERSION,
  name: 'two_stage_random_lesson_quizzes',
  signature: signatureFor(up, signature),
  up,
});

const createPicturePuzzlesMigration = (up, signature) => defineMigration({
  version: PICTURE_PUZZLES_VERSION,
  name: 'picture_mini_game_puzzles',
  signature: signatureFor(up, signature),
  up,
});

const createPictureCreationsMigration = (up, signature) => defineMigration({
  version: PICTURE_CREATIONS_VERSION,
  name: 'picture_creations',
  signature: signatureFor(up, signature),
  up,
});

const createPictureCreationsByPlayersMigration = (up, signature) => defineMigration({
  version: PICTURE_CREATIONS_BY_PLAYERS_VERSION,
  name: 'picture_creations_by_players',
  signature: signatureFor(up, signature),
  up,
});

const createProblemEnglishMigration = (up, signature) => defineMigration({
  version: PROBLEM_ENGLISH_VERSION,
  name: 'problem_english_text',
  signature: signatureFor(up, signature),
  up,
});

const createRlsEveryTableMigration = (up, signature) => defineMigration({
  version: RLS_EVERY_TABLE_VERSION,
  name: 'rls_on_every_table',
  signature: signatureFor(up, signature),
  up,
});

const createInvokerViewsMigration = (up, signature) => defineMigration({
  version: INVOKER_VIEWS_VERSION,
  name: 'views_run_as_caller',
  signature: signatureFor(up, signature),
  up,
});

const createSurveyOrderCompatibilityMigration = (up, signature) => defineMigration({
  version: SURVEY_ORDER_COMPATIBILITY_VERSION,
  name: 'survey_order_compatibility',
  signature: signatureFor(up, signature),
  up,
});

const createSurveyOptionsOrderCompatibilityMigration = (up, signature) => defineMigration({
  version: SURVEY_OPTIONS_ORDER_COMPATIBILITY_VERSION,
  name: 'survey_options_order_compatibility',
  signature: signatureFor(up, signature),
  up,
});

const createArcadeTiebreakMigration = (up, signature) => defineMigration({
  version: ARCADE_TIEBREAK_VERSION,
  name: 'arcade_tiebreak',
  signature: signatureFor(up, signature),
  up,
});

module.exports = {
  createSurveyOrderCompatibilityMigration,
  createSurveyOptionsOrderCompatibilityMigration,
  createArcadeTiebreakMigration,
  createInvokerViewsMigration,
  createRlsEveryTableMigration,
  createProblemEnglishMigration,
  createPicturePuzzlesMigration,
  createPictureCreationsMigration,
  createPictureCreationsByPlayersMigration,
  createHeartCursorNameMigration,
  createLessonCodeFilesMigration,
  createLessonSlideFilesEnMigration,
  createRandomizedLessonQuizMigration,
  createTwoStageRandomQuizMigration,
  createFirstLessonAchievementMigration,
  createPlacementBasicMigration,
  createMiniGameStartersMigration,
  createContentEnMigration,
  createBilingualFeedbackMigration,
  createAiTaskLangMigration,
  createArcaneDescriptionMigration,
  createArcaneArtworkMigration,
  createArcaneSetMigration,
  createEnglishNamesMigration,
  createLevelSyncMigration,
  createLevelRewardsMigration,
  createLevelCurveMigration,
  createThemeArtworkClassicMigration,
  createThemeArtworkMigration,
  createForestArtworkMigration,
  createClassicSetEffectsMigration,
  createCosmeticsRefreshMigration,
  createCompetitivePoolMigration,
  createSchemaCleanupMigration,
  createArcadeGuessPayoutsMigration,
  createArcadeSpectatorsMigration,
  createArcadeRoundKindsMigration,
  createAchievementEasyDifficultyMigration,
  createArcadeAchievementRewardsMigration,
  createArcadeQualityBreakdownMigration,
  createApplicationSchemaMigration,
  createAuthProvisioningMigration,
  createCoreSchemaMigration,
  createDataApiSecurityMigration,
  createMiniGameChoicesMigration,
  createTutorialsSeenMigration,
};
