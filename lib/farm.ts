// Tactical DeFi farm-plan generator derived strictly from snapshot fields
// (category, chains, tvl_usd, and no-token runway age_days). Zero protocol names
// are hardcoded: every recommendation follows from chain fee architecture,
// protocol liquidity depth, and category mechanics.

export interface SnapshotProtocolInput {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface StructuredFarmStep {
  title: string;
  action: string;
  cost: string;
  time: string;
  formatted: string;
}

export interface FarmEconomics {
  primary_chain: string;
  secondary_chain: string | null;
  fee_regime: string;
  tx_gas_usd: number;
  capital_usd: number;
  total_gas_usd: number;
  hold_days: number;
  weekly_touches: number;
}

const SUB_CENT_CHAINS = new Set([
  'Solana', 'Sui', 'Aptos', 'Sei', 'Stellar', 'TON', 'Movement', 'XRPL',
  'Bittensor', 'Monad', 'Plume Mainnet', 'Sonic', 'Flare', 'Pharos', 'Near',
  'Starknet', 'Algorand', 'Hedera', 'Injective', 'Osmosis', 'Cardano',
]);

const L2_ROLLUP_CHAINS = new Set([
  'Base', 'Arbitrum', 'Optimism', 'Ink', 'Unichain', 'Linea', 'Scroll',
  'Blast', 'Polygon', 'zkSync Era', 'ZKsync Era', 'Mantle', 'Katana', 'Mode',
  'Robinhood Chain', 'Corn', 'Taiko', 'Abstract', 'World Chain', 'Fraxtal',
  'Bob', 'Manta', 'Metis', 'Soneium', 'Zircuit',
]);

const ALT_EVM_CHAINS = new Set([
  'Avalanche', 'Binance', 'BSC', 'Tron', 'Gnosis', 'Cronos', 'Core',
  'Berachain', 'Hyperliquid L1', 'Bitlayer', 'Rootstock', 'Celo', 'Kava',
  'Kaia', 'Flow', 'Telos', 'Citrea', 'Hemi',
]);

function chainFeeProfile(chain: string): { txGas: number; regime: string; rank: number } {
  if (SUB_CENT_CHAINS.has(chain)) return { txGas: 0.04, regime: 'sub-cent L1/SVM', rank: 1 };
  if (L2_ROLLUP_CHAINS.has(chain)) return { txGas: 0.15, regime: 'low-fee L2 rollup', rank: 2 };
  if (ALT_EVM_CHAINS.has(chain)) return { txGas: 0.45, regime: 'low-cost EVM/alt-L1', rank: 3 };
  if (chain === 'Ethereum' || chain === 'Bitcoin') return { txGas: 5.5, regime: 'L1 mainnet', rank: 5 };
  return { txGas: 0.35, regime: 'standard smart-contract chain', rank: 4 };
}

/**
 * Pick the optimal farming venue from DefiLlama's TVL-ordered chains array:
 * keep chains[0] (deepest liquidity) whenever it is already low-gas; only route to a
 * secondary chain within the top-3 liquidity venues when chains[0] is high-gas L1 mainnet.
 */
export function selectFarmingVenue(chains: string[]): {
  primary: string;
  secondary: string | null;
  txGas: number;
  regime: string;
} {
  if (chains.length === 0) {
    return { primary: 'its primary network', secondary: null, txGas: 0.5, regime: 'onchain deployment' };
  }
  const lead = chains[0]!;
  const leadProfile = chainFeeProfile(lead);
  if (leadProfile.rank <= 3 || chains.length === 1) {
    return {
      primary: lead,
      secondary: chains[1] ?? null,
      txGas: leadProfile.txGas,
      regime: leadProfile.regime,
    };
  }
  const topCandidates = chains.slice(0, 3).map((c, idx) => ({ chain: c, idx, ...chainFeeProfile(c) }));
  topCandidates.sort((a, b) => a.rank - b.rank || a.idx - b.idx);
  const best = topCandidates[0]!;
  const other = chains.find((c) => c !== best.chain) ?? null;
  return { primary: best.chain, secondary: other, txGas: best.txGas, regime: best.regime };
}

function fmtGas(usd: number): string {
  if (usd < 0.1) return `~$${usd.toFixed(2)}`;
  if (usd < 2) return `~$${usd.toFixed(2)}`;
  return `~$${Math.round(usd)}`;
}

export function deriveFarmEconomics(p: SnapshotProtocolInput, ageDays: number | null): FarmEconomics {
  const venue = selectFarmingVenue(p.chains);
  let capital = 100;
  if (p.tvl_usd >= 1_000_000_000) capital = 500;
  else if (p.tvl_usd >= 250_000_000) capital = 350;
  else if (p.tvl_usd >= 50_000_000) capital = 250;
  else if (p.tvl_usd >= 20_000_000) capital = 150;

  let holdDays = 30;
  if (ageDays !== null && ageDays < 180) holdDays = 60;
  else if (ageDays === null || ageDays < 420) holdDays = 45;

  const cat = (p.category ?? '').toLowerCase();
  const activeVenue = cat.includes('dex') || cat.includes('deriv') || cat.includes('perp') || cat.includes('prediction');
  const weeklyTouches = activeVenue ? 2 : 1;
  const totalTxs = 3 + Math.ceil(holdDays / 7) * weeklyTouches;
  const totalGas = Math.round(totalTxs * venue.txGas * 100) / 100;

  return {
    primary_chain: venue.primary,
    secondary_chain: venue.secondary,
    fee_regime: venue.regime,
    tx_gas_usd: venue.txGas,
    capital_usd: capital,
    total_gas_usd: Math.max(0.15, totalGas),
    hold_days: holdDays,
    weekly_touches: weeklyTouches,
  };
}

function formatStepString(action: string, cost: string, time: string): string {
  let out = `${action} Cost: ${cost}. Time: ${time}.`;
  if (out.length > 590) out = `${out.slice(0, 587)}...`;
  if (out.length < 24) out = `${out} Maintain position records for snapshot verification.`;
  return out;
}

/** Category-specific, chain-aware 5-step farming plan for a pre-token protocol. */
export function buildFarmPlan(p: SnapshotProtocolInput, ageDays: number | null): {
  economics: FarmEconomics;
  steps: StructuredFarmStep[];
} {
  const eco = deriveFarmEconomics(p, ageDays);
  const cat = (p.category ?? '').toLowerCase();
  const chain = eco.primary_chain;
  const cap = eco.capital_usd;
  const txGas = fmtGas(eco.tx_gas_usd);
  const setupGas = fmtGas(eco.tx_gas_usd * 2);
  const weeklyGas = fmtGas(eco.tx_gas_usd * eco.weekly_touches);
  const weeks = Math.ceil(eco.hold_days / 7);

  let coreTitle = 'Core Liquidity Position';
  let coreAction = `Deposit $${cap} of USDC or native collateral into ${p.name} on ${chain} (${eco.fee_regime}) and confirm receipt shares in your wallet.`;
  let cadenceTitle = 'Recurring Epoch Activity';
  let cadenceAction = `Execute ${eco.weekly_touches} organic interaction per week on ${chain}—rebalancing, compounding yield, or topping up $15–$25—across ${weeks} weekly epochs.`;

  if (cat.includes('risk curator') || cat.includes('curator')) {
    coreTitle = 'Curated Vault Allocation';
    coreAction = `Supply $${cap} of USDC or WETH into ${p.name}'s highest-TVL curated lending vault on ${chain} to accrue continuous share-seconds without L1 gas drag.`;
    cadenceTitle = 'Utilization & Epoch Check';
    cadenceAction = `Review vault utilization and curator fee splits weekly on ${chain}, adding a small $20 deposit or reward harvest once per epoch to log active wallet retention.`;
  } else if (cat.includes('allocator') || cat.includes('yield aggregator')) {
    coreTitle = 'Automated Vault Share Mint';
    coreAction = `Deposit $${cap} into ${p.name}'s flagship strategy vault on ${chain} and hold the liquid vault receipt token untouched in the farming wallet.`;
    cadenceTitle = 'Strategy Epoch Cadence';
    cadenceAction = `Perform one weekly vault check and a minor $15–$25 deposit or pool rotation on ${chain} over ${weeks} weeks so both time-weighted TVL and transaction count qualify.`;
  } else if (cat.includes('lending') || cat.includes('collateral')) {
    coreTitle = 'Supply & Conservative Borrow Loop';
    const borrowAmt = Math.round(cap * 0.35);
    coreAction = `Supply $${cap} of blue-chip collateral to ${p.name} on ${chain} and borrow $${borrowAmt} of stablecoins (under 40% LTV) so both lender and borrower points accrue.`;
    cadenceTitle = 'Health-Factor & Interest Touch';
    cadenceAction = `Monitor health factor above 2.0 weekly on ${chain} and make one partial interest repayment or collateral top-up every 7 days across ${weeks} epochs.`;
  } else if (cat.includes('cdp') || cat.includes('dual-token') || cat.includes('stable')) {
    coreTitle = 'CDP Mint & Stability Deposit';
    const mintAmt = Math.round(cap * 0.45);
    coreAction = `Post $${cap} of collateral in ${p.name} on ${chain} to mint ~$${mintAmt} of the protocol stable asset, then stake or hold it in the native savings module.`;
    cadenceTitle = 'Collateral Ratio Maintenance';
    cadenceAction = `Keep collateralization safely above liquidation thresholds and execute one stability-pool claim or mint adjustment per week on ${chain}.`;
  } else if (cat.includes('dex') || cat.includes('liquidity manager')) {
    coreTitle = 'Concentrated LP & Spot Routing';
    coreAction = `Provide $${cap} into a correlated or blue-chip pair on ${p.name} (${chain}) within an active fee tier so your LP position earns real swap volume daily.`;
    cadenceTitle = 'Bi-Weekly Volume & Range Rebalance';
    cadenceAction = `Route 2 spot swaps ($40–$80 notional) and rebalance LP ticks as needed each week on ${chain} to build organic maker and taker footprint.`;
  } else if (cat.includes('deriv') || cat.includes('perp') || cat.includes('interest rate')) {
    coreTitle = 'Margin Vault & Delta-Neutral Position';
    coreAction = `Fund $${cap} USDC margin on ${p.name} (${chain}) and allocate half to its liquidity/maker vault while opening a low-leverage (1x–2x) hedged position with the rest.`;
    cadenceTitle = 'Funding-Epoch Trade Cadence';
    cadenceAction = `Place 2 small limit orders per week on ${chain} with strict stop-loss bounds, avoiding wash-trade round-trips that sybil filters penalize.`;
  } else if (cat.includes('basis')) {
    coreTitle = 'Delta-Neutral Basis Mint';
    coreAction = `Mint or stake $${cap} into ${p.name}'s delta-neutral basis yield token on ${chain}, locking into the funding-rate accrual tier with the longest multiplier boost.`;
    cadenceTitle = 'Funding Regime & Cooldown Check';
    cadenceAction = `Track 7-day funding yields weekly on ${chain} and compound or roll epoch positions once a week while respecting unstaking cooldown windows.`;
  } else if (cat.includes('rwa')) {
    coreTitle = 'Tokenized RWA Treasury Position';
    coreAction = `Check eligibility rules first, then mint or acquire $${cap} of ${p.name}'s tokenized yield instrument on ${chain} and hold it in self-custody.`;
    cadenceTitle = 'NAV Accrual & Composable Use';
    cadenceAction = `Hold across ${weeks} weekly NAV accrual checkpoints on ${chain}, pairing a small portion in approved DeFi collateral pools if the protocol tracks composable usage.`;
  } else if (cat.includes('prediction')) {
    coreTitle = 'Multi-Market Limit Liquidity';
    coreAction = `Deposit $${cap} USDC on ${p.name} (${chain}) and post resting limit orders across 3–4 liquid event markets with distinct settlement dates.`;
    cadenceTitle = 'Weekly Resolution & Order Refresh';
    cadenceAction = `Settle resolved shares and rotate resting maker orders twice a week on ${chain} to build genuine multi-market volume and open-interest history.`;
  } else if (cat.includes('restak') || cat.includes('staking pool') || cat.includes('anchor btc') || cat.includes('decentralized btc')) {
    coreTitle = 'Restaked / Wrapped Asset Receipt';
    coreAction = `Deposit $${cap} of native ETH/BTC or liquid collateral into ${p.name} on ${chain} and retain the receipt token in your wallet without selling it.`;
    cadenceTitle = 'Operator Delegation & Epoch Hold';
    cadenceAction = `Verify active operator delegation or vault multiplier status weekly on ${chain} so points compound uninterrupted through ${weeks} snapshot epochs.`;
  } else if (cat.includes('chain') || cat.includes('payment') || cat.includes('card')) {
    coreTitle = 'Native Bridge & Ecosystem Deployment';
    coreAction = `Move $${cap} onto ${p.name} (${chain}) via its canonical rail and deploy across at least two native contracts or payment channels rather than leaving idle balances.`;
    cadenceTitle = 'Distinct-Month & Contract Breadth';
    cadenceAction = `Transact once per week across distinct native apps on ${chain} over ${eco.hold_days} days to satisfy active-week and contract-diversity sybil checks.`;
  } else if (cat.includes('insurance')) {
    coreTitle = 'Underwriting Capital Pool Stake';
    coreAction = `Supply $${cap} of stablecoin underwriting capital to ${p.name}'s diversified risk pool on ${chain} or purchase low-cost smart-contract cover.`;
    cadenceTitle = 'Epoch Rollover & Claim Monitoring';
    cadenceAction = `Maintain staked underwriting shares across ${weeks} weekly epochs on ${chain} and review pool utilization before lockup rollover dates.`;
  } else if (cat.includes('yield') || cat.includes('leveraged') || cat.includes('farm')) {
    coreTitle = 'Principal / Yield Split Position';
    coreAction = `Deposit $${cap} into ${p.name}'s primary yield or Liquidity Pool market on ${chain}, avoiding >2x leverage where borrow drag erodes net returns.`;
    cadenceTitle = 'Weekly Yield Claim & Roll';
    cadenceAction = `Harvest accrued incentives or roll maturing positions once a week on ${chain} to record consistent multi-epoch participation.`;
  }

  const crossChainText = eco.secondary_chain !== null
    ? `Bridge or fund a dedicated farming wallet on ${chain} (${eco.fee_regime}, lowest gas among ${p.chains.length} tracked chains; ${eco.secondary_chain} is an optional secondary leg) with $${cap} plus a gas buffer.`
    : `Fund a dedicated clean EOA wallet on ${chain} (${eco.fee_regime}) with $${cap} of working capital plus a native gas buffer, avoiding CEX-shared deposit addresses.`;

  const rawSteps: Array<{ title: string; action: string; cost: string; time: string }> = [
    {
      title: 'Wallet & Low-Gas Venue Setup',
      action: crossChainText,
      cost: `${txGas} funding gas on ${chain}`,
      time: '10 minutes',
    },
    {
      title: coreTitle,
      action: coreAction,
      cost: `$${cap} deployed capital + ${setupGas} contract gas`,
      time: '15 minutes setup',
    },
    {
      title: cadenceTitle,
      action: cadenceAction,
      cost: `${weeklyGas}/week in ${chain} gas (~${fmtGas(eco.total_gas_usd)} over ${weeks} weeks)`,
      time: `10 minutes/week`,
    },
    {
      title: 'Snapshot Retention Window',
      action: `Keep the $${cap} principal active in ${p.name} for at least ${eco.hold_days} consecutive days (${p.tvl_usd >= 50_000_000 ? 'watchlist scale rewards time-weighted capital' : 'early-radar stage rewards early cohort longevity'}).`,
      cost: `$${cap} opportunity lockup ($0 extra protocol fee)`,
      time: `${eco.hold_days} days`,
    },
    {
      title: 'Approval Hygiene & Official Claim Check',
      action: `Record deposit tx hashes, revoke unused token allowances on ${chain} after unwinding, and verify any future points or TGE claim strictly via ${p.name}'s official documentation.`,
      cost: `${txGas} approval-revoke gas; $0 to verify`,
      time: '10 minutes at exit',
    },
  ];

  const steps: StructuredFarmStep[] = rawSteps.map((s) => ({
    ...s,
    formatted: formatStepString(s.action, s.cost, s.time),
  }));

  return { economics: eco, steps };
}
