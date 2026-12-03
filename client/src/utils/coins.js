// How a coin balance is shown (fix list item 11, 2026-11-17).
//
// The owner chose a display cap rather than a wallet cap: coins past 99,999
// are still the player's and still spend, but every place that shows a
// balance stops at 99,999. Use this for balances only - prices and rewards
// are shown as they are.
//
// A capped balance reads "99,999+" so it does not look like the real amount
// (bug report L16); exactCoins gives the full figure for a tooltip.
export const COIN_DISPLAY_CAP = 99_999;

const balanceOf = (value) => Math.max(0, Number(value) || 0);

export const displayCoins = (value, locale) => {
  const coins = balanceOf(value);
  return coins > COIN_DISPLAY_CAP
    ? `${COIN_DISPLAY_CAP.toLocaleString(locale)}+`
    : coins.toLocaleString(locale);
};

export const exactCoins = (value, locale) => balanceOf(value).toLocaleString(locale);
