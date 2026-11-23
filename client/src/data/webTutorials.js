// Guided-tour text for the learning pages (components/WebTutorialModal.jsx).
//
// Every title and description here is a translation key; WebTutorialModal runs
// t() on them at render, so the tour follows a language switch. The text lives
// in public/locales/{th,en}/translation.json under `tutorials`.
// Where a step names a button, the text uses the same label the button shows.
export const webTutorials = [
  {
    id: "learning-overview",
    route: "/learn",
    title: "tutorials.page.learningOverview.title",
    description: "tutorials.page.learningOverview.description",
    steps: [
      {
        id: "learning-progress",
        target: '[data-tour="learning-progress"]',
        title: "tutorials.step.learningProgress.title",
        description: "tutorials.step.learningProgress.description",
      },
      {
        id: "continue-learning",
        target: '[data-tour="continue-learning"]',
        title: "tutorials.step.continueLearning.title",
        description: "tutorials.step.continueLearning.description",
      },
      {
        id: "lesson-modules",
        target: '[data-tour="lesson-modules"]',
        title: "tutorials.step.lessonModules.title",
        description: "tutorials.step.lessonModules.description",
      },
    ],
  },
  {
    id: "lesson-page",
    route: "/lesson/:lessonId",
    title: "tutorials.page.lessonPage.title",
    description: "tutorials.page.lessonPage.description",
    steps: [
      {
        id: "lesson-content",
        target: '[data-tour="lesson-content"]',
        title: "tutorials.step.lessonContent.title",
        description: "tutorials.step.lessonContent.description",
      },
      {
        id: "lesson-exercise",
        target: '[data-tour="lesson-exercise"]',
        title: "tutorials.step.lessonExercise.title",
        description: "tutorials.step.lessonExercise.description",
      },
    ],
  },
  {
    id: "exercise-page",
    route: "/exercise/:lessonId",
    title: "tutorials.page.exercisePage.title",
    description: "tutorials.page.exercisePage.description",
    steps: [
      {
        id: "exercise-editor",
        target: '[data-tour="exercise-editor"]',
        title: "tutorials.step.exerciseEditor.title",
        description: "tutorials.step.exerciseEditor.description",
      },
      {
        id: "run-code",
        target: '[data-tour="run-code"]',
        title: "tutorials.step.runCode.title",
        description: "tutorials.step.runCode.description",
      },
      {
        id: "submit-exercise",
        target: '[data-tour="submit-exercise"]',
        title: "tutorials.step.submitExercise.title",
        description: "tutorials.step.submitExercise.description",
      },
    ],
  },
  {
    id: "debug-page",
    route: "/debug",
    title: "tutorials.page.debugPage.title",
    description: "tutorials.page.debugPage.description",
    steps: [
      {
        id: "debug-editor",
        target: '[data-tour="ai-task-editor"]',
        title: "tutorials.step.debugEditor.title",
        description: "tutorials.step.debugEditor.description",
      },
      {
        id: "debug-tests",
        target: '[data-tour="ai-task-tests"]',
        title: "tutorials.step.debugTests.title",
        description: "tutorials.step.debugTests.description",
      },
      {
        id: "debug-submit",
        target: '[data-tour="ai-task-submit"]',
        title: "tutorials.step.debugSubmit.title",
        description: "tutorials.step.debugSubmit.description",
      },
    ],
  },
  {
    id: "challenge-page",
    route: "/challenge",
    title: "tutorials.page.challengePage.title",
    description: "tutorials.page.challengePage.description",
    steps: [
      {
        id: "challenge-editor",
        target: '[data-tour="ai-task-editor"]',
        title: "tutorials.step.challengeEditor.title",
        description: "tutorials.step.challengeEditor.description",
      },
      {
        id: "challenge-tests",
        target: '[data-tour="ai-task-tests"]',
        title: "tutorials.step.challengeTests.title",
        description: "tutorials.step.challengeTests.description",
      },
      {
        id: "challenge-submit",
        target: '[data-tour="ai-task-submit"]',
        title: "tutorials.step.challengeSubmit.title",
        description: "tutorials.step.challengeSubmit.description",
      },
    ],
  },
  {
    id: "mini-game-page",
    route: "/mini-game/:lessonId",
    title: "tutorials.page.miniGamePage.title",
    description: "tutorials.page.miniGamePage.description",
    steps: [
      {
        id: "mini-game-editor",
        target: '[data-tour="mini-game-editor"]',
        title: "tutorials.step.miniGameEditor.title",
        description: "tutorials.step.miniGameEditor.description",
      },
      {
        id: "mini-game-run",
        target: '[data-tour="mini-game-run"]',
        title: "tutorials.step.miniGameRun.title",
        description: "tutorials.step.miniGameRun.description",
      },
      {
        id: "mini-game-submit",
        target: '[data-tour="mini-game-submit"]',
        title: "tutorials.step.miniGameSubmit.title",
        description: "tutorials.step.miniGameSubmit.description",
      },
    ],
  },
];

export const getWebTutorial = (tutorialId) =>
  webTutorials.find((tutorial) => tutorial.id === tutorialId) || null;

export const getTutorialsForRoute = (pathname) =>
  webTutorials.filter((tutorial) => {
    if (tutorial.route.includes(":lessonId")) {
      return pathname.startsWith(tutorial.route.replace("/:lessonId", "/"));
    }

    return pathname === tutorial.route;
  });
