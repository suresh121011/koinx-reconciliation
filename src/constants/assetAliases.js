const ASSET_ALIASES = {
  BTC: ['BTC', 'BITCOIN', 'XBT'],
  ETH: ['ETH', 'ETHEREUM'],
  USDT: ['USDT', 'TETHER'],
  USDC: ['USDC', 'USD COIN', 'USDCOIN'],
};

const REVERSE_ASSET_LOOKUP = (() => {
  const map = new Map();
  for (const [canonical, aliases] of Object.entries(ASSET_ALIASES)) {
    map.set(canonical, canonical);
    for (const a of aliases) map.set(a.toUpperCase(), canonical);
  }
  return map;
})();

module.exports = { ASSET_ALIASES, REVERSE_ASSET_LOOKUP };
