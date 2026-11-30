export function amountOut(
  input: bigint,
  reserveIn: bigint,
  reserveOut: bigint,
) {
  if (input < 0n || reserveIn <= 0n || reserveOut <= 0n)
    throw RangeError("Invalid pool reserves or input");
  return (input * 997n * reserveOut) / (reserveIn * 1000n + input * 997n);
}

export function scanPool(
  reserve0: bigint,
  reserve1: bigint,
  token1Decimals = 18,
  order0 = 10_000_000n,
) {
  if (
    reserve0 <= 0n ||
    reserve1 <= 0n ||
    !Number.isInteger(token1Decimals) ||
    token1Decimals < 0 ||
    token1Decimals > 255 ||
    order0 < 0n
  )
    throw RangeError("Invalid pool");
  let lo = 0n,
    hi = reserve1;
  while (lo + 1n < hi) {
    const sell = (lo + hi) / 2n;
    const out = amountOut(sell, reserve1, reserve0);
    if (
      (reserve0 - out) * reserve1 * 100n <=
      98n * reserve0 * (reserve1 + sell)
    )
      hi = sell;
    else lo = sell;
  }
  return {
    postTradeSpot2pct: hi,
    averageFill2pct: (1000n * reserve1 + 49n * 997n - 1n) / (49n * 997n),
    deepForOrder: order0 * 1000n < reserve0,
    sensitiveForUnit: 10n ** BigInt(token1Decimals) >= hi,
  };
}
