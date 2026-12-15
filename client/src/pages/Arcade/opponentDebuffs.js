// Debuffs on an opponent right now, for the badge on its player card. The shop
// poll gives each opponent's effects with local expiry times
// (useShopEconomy.js); self buffs are the owner's business and stay hidden.
const SELF_BUFFS = new Set(['shield', 'scoreMultiplier', 'aiHelper']);

export function activeDebuffs(serverEffects, now) {
  return (serverEffects || [])
    .filter(effect => effect.expiresAt > now && !SELF_BUFFS.has(effect.type))
    .map(effect => ({ type: effect.type, secondsLeft: Math.ceil((effect.expiresAt - now) / 1000) }))
    .sort((a, b) => b.secondsLeft - a.secondsLeft);
}
