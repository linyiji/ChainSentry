import { SessionProvider } from "../../components/product/SessionProvider";
import { ProductShell } from "../../components/product/ProductShell";
import "../workstation/workstation.css";
import "../workstation/run004-stage.css";
import "./product.css";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "ChainSentry · 跨链策略金库",
  description: "金库资产、保护规则与跨链哨兵",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <ProductShell>{children}</ProductShell>
    </SessionProvider>
  );
}
