// The rank mail sent when a Competitive challenge is closed, in both languages.
//
// The Thai text must NOT contain the phrases CompetitiveArena.jsx
// (getLocalizedMailTitle / getLocalizedMailContent) matches to swap in its
// test-challenge template: that template hardcodes "100/100", so a real mail
// that matched it would show a false score.
function rankMail({ challengeTitle, rank, score, coins }) {
  return {
    title: `สรุปอันดับโจทย์: ${challengeTitle}`,
    content: `คุณได้อันดับที่ ${rank} ในโจทย์ '${challengeTitle}' คะแนนของคุณคือ ${score}/100 และได้รับ ${coins} Code Coins`,
    titleEn: `Challenge Summary: ${challengeTitle}`,
    contentEn: `Congratulations! You placed rank ${rank} in '${challengeTitle}'. Your score is ${score}/100 and you received ${coins} Code Coins.`,
  };
}

module.exports = { rankMail };
