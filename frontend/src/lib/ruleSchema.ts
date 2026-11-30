import { z } from "zod";
import {
  formatUnits,
  parseUnits,
  isAddressEqual,
  isAddress,
  type Address,
} from "viem";
import { pair } from "./network";
export const presets = [
  "Hackathon Demo: 10 mUSDC × 2",
  "Blue-Chip Conservative",
  "L2 Ecosystem Growth",
] as const;
export const contextSchema = z.object({
  pairAddress: z
    .string()
    .refine((v) => isAddress(v) && isAddressEqual(v as Address, pair)),
  observedBlock: z
    .string()
    .max(34)
    .regex(/^[1-9]\d*$/),
  reserve0: z
    .string()
    .max(34)
    .regex(/^[1-9]\d*$/),
  reserve1: z
    .string()
    .max(34)
    .regex(/^[1-9]\d*$/),
});
const amount = (precision: number, bits = 112, allowZero = false) =>
  z
    .string()
    .max(60)
    .regex(new RegExp("^(0|[1-9]\\d*)(\\.\\d{1," + precision + "})?$"))
    .refine((v) => {
      try {
        const n = parseUnits(v, precision);
        return (allowZero || n > 0n) && n < 1n << BigInt(bits);
      } catch {
        return false;
      }
    });
const integer = (max: number, min = 1) =>
  z
    .string()
    .regex(/^\d+$/)
    .refine((v) => Number(v) >= min && Number(v) <= max);
export const formSchema = z
  .object({
    amountPerExecution: amount(6),
    maxTotalSpend: amount(6, 128),
    maxExecutions: integer(4294967295),
    minInterval: integer(4294967295, 0),
    minReserve0Floor: amount(6, 112, true),
    minReserve1Floor: amount(18, 112, true),
    maxReserveDropBps: integer(10000),
    slippageBps: integer(1000, 0),
    maxReferenceAge: integer(4294967295, 0),
    maxConsecutiveFailures: integer(65535),
    maxWhaleSellAmount: amount(18),
    maxWhaleBuyAmount: amount(6),
    pauseOnWhaleBuy: z.boolean(),
    maxMonitoredEvents: integer(4294967295),
  })
  .refine((f) => {
    try {
      return (
        parseUnits(f.maxTotalSpend, 6) >= parseUnits(f.amountPerExecution, 6)
      );
    } catch {
      return false;
    }
  }, "预算低于单笔投入");
export type Form = z.infer<typeof formSchema>;
export type Context = z.infer<typeof contextSchema>;
export function parameters(f: Form) {
  formSchema.parse(f);
  return {
    amountPerExecution: parseUnits(f.amountPerExecution, 6),
    maxTotalSpend: parseUnits(f.maxTotalSpend, 6),
    maxExecutions: Number(f.maxExecutions),
    minInterval: Number(f.minInterval),
    minReserve0Floor: parseUnits(f.minReserve0Floor, 6),
    minReserve1Floor: parseUnits(f.minReserve1Floor, 18),
    maxReserveDropBps: Number(f.maxReserveDropBps),
    slippageBps: Number(f.slippageBps),
    maxReferenceAge: Number(f.maxReferenceAge),
    maxConsecutiveFailures: Number(f.maxConsecutiveFailures),
    maxWhaleSellAmount: parseUnits(f.maxWhaleSellAmount, 18),
    maxWhaleBuyAmount: parseUnits(f.maxWhaleBuyAmount, 6),
    pauseOnWhaleBuy: f.pauseOnWhaleBuy,
    maxMonitoredEvents: Number(f.maxMonitoredEvents),
  };
}
export function preset(index: number, c: Context): Form {
  const floor = [50n, 75n, 40n][index],
    a = ["10", "20", "15"][index];
  return {
    amountPerExecution: a,
    maxTotalSpend: String(Number(a) * 2),
    maxExecutions: "2",
    minInterval: ["120", "86400", "3600"][index],
    minReserve0Floor: formatUnits((BigInt(c.reserve0) * floor) / 100n, 6),
    minReserve1Floor: formatUnits((BigInt(c.reserve1) * floor) / 100n, 18),
    maxReserveDropBps: ["2000", "1000", "2500"][index],
    slippageBps: ["100", "50", "150"][index],
    maxReferenceAge: ["3600", "259200", "14400"][index],
    maxConsecutiveFailures: "2",
    maxWhaleSellAmount: formatUnits(BigInt(c.reserve1) / 50n, 18),
    maxWhaleBuyAmount: formatUnits(BigInt(c.reserve0) / 100n, 6),
    pauseOnWhaleBuy: false,
    maxMonitoredEvents: "20",
  };
}
const meta = { mode: z.enum(["llm", "fallback_preset"]), message: z.string() };
export const resultSchema = z.discriminatedUnion("status", [
  z.object({
    ...meta,
    status: z.literal("compiled"),
    draft: formSchema,
    context: contextSchema,
    raw: z.record(z.string(), z.union([z.string(), z.boolean()])),
  }),
  z.object({
    ...meta,
    status: z.literal("needs_clarification"),
    alternatives: z.array(z.string()),
  }),
  z.object({
    ...meta,
    status: z.literal("unsupported_intent"),
    alternatives: z.array(z.string()),
  }),
]);
