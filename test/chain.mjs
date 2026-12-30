// A small in-memory stand-in for the Asentum contract runtime, built from the
// documented globals. It is NOT the real chain: run a testnet check as well.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export function createChain() {
  const contracts = new Map();
  let balances = new Map();
  let now = 1_000_000n;
  const bal = (a) => balances.get(a) || 0n;
  const pay = (from, to, amount) => {
    if (bal(from) < amount) throw new Error('insufficient ASE');
    balances.set(from, bal(from) - amount);
    balances.set(to, bal(to) + amount);
  };

  function invoke(sender, address, method, args, value, stack) {
    const c = contracts.get(address);
    if (!c) throw new Error('no contract');
    if (stack.includes(address)) throw new Error('reentrancy');
    pay(sender, address, value);
    const payouts = [];
    const s = c.store;
    const ctx = vm.createContext({
      BigInt,
      msg: { sender, value, contractAddress: address },
      chain: { blockTimestamp: now, blockNumber: 1n, chainId: 1423n },
      storage: {
        get: (k) => s.get(k),
        set: (k, v) => void s.set(k, String(v)),
        has: (k) => s.has(k),
        delete: (k) => s.delete(k),
      },
      assert: (ok, why) => { if (!ok) throw new Error(why); },
      emit: () => {},
      transfer: (to, amount) => payouts.push([to, BigInt(amount)]),
      E: (to, opts = {}) => new Proxy({}, {
        get: (_, m) => (...a) => readOnly
          ? (() => { throw new Error('E(): cross-contract calls not available in this context'); })()
          : invoke(address, to, m, a, opts.value || 0n, [...stack, address]),
      }),
    });
    const api = vm.runInContext(c.source, ctx);
    if (!Object.hasOwn(api, method)) throw new Error('no method ' + method);
    const result = api[method](...args);
    for (const [to, amount] of payouts) pay(address, to, amount);
    return result === undefined ? result : JSON.parse(JSON.stringify(result));
  }

  let readOnly = false;
  return {
    deploy(address, file, replace = {}) {
      let source = readFileSync(file, 'utf8');
      for (const [from, to] of Object.entries(replace)) source = source.replace(from, to);
      contracts.set(address, { source, store: new Map() });
      return address;
    },
    fund: (a, amount) => balances.set(a, bal(a) + amount),
    balance: bal,
    advance: (ms) => (now += ms),
    // a read-only call: like the node's, it cannot reach another contract
    view(sender, to, method, args = []) {
      readOnly = true;
      try {
        return this.send(sender, to, method, args);
      } finally {
        readOnly = false;
      }
    },
    // one transaction: everything rolls back if anything throws
    send(sender, to, method, args = [], value = 0n) {
      const savedBalances = new Map(balances);
      const saved = [...contracts.values()].map((c) => [c, new Map(c.store)]);
      try {
        return invoke(sender, to, method, args, value, []);
      } catch (err) {
        balances = savedBalances;
        for (const [c, store] of saved) c.store = store;
        throw err;
      }
    },
  };
}
