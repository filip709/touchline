import deployment from './deployment.json';

// Name and colours live here so a rebrand is a one-file change.
export const BRAND = {
  name: 'Touchline',
  tagline: 'Sports betting on the Asentum testnet',
  colors: { bg: '#07130d', card: '#0d1f15', field: '#152c1f', line: '#24432f', text: '#f0f7ee', muted: '#8fa896', accent: '#c6f24e', accent2: '#6fd6ff', onAccent: '#16240a', danger: '#ff9a8b' },
};
export const RPC = 'https://testnet.asentum.com';
export const BOOK = deployment.book;
export const BADGE_CONTRACT = deployment.badges;
// Earlier books. The owner can still take their banks out.
export const OLD_BOOKS = deployment.oldBooks ?? [];

// A team is a token community: the same tokens as on the Lattice swap.
export const TEAMS = [
  { address: '0x2bda01c4e1d6d61652a1646734c9035fdd5d9783', symbol: 'PLAY' },
  { address: '0xbea7c12cba13eddd8e8ad77ff8f62fcf27736d20', symbol: 'NOVA' },
  { address: '0xb204604f7ce319891edde76feb662f6447135a57', symbol: 'BET' },
];
