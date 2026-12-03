import { Landing } from "../components/landing/Landing";
import { landingEvidence } from "../components/landing/evidence";
import "../components/landing/landing.css";

export const metadata = {
  title: "ChainSentry · Autonomous DeFi Strategy Workstation",
  description:
    "Design and stress-test non-custodial DCA and treasury strategies on Base, with cross-chain liquidity monitoring powered by Reactive Network.",
};

export default function Home() {
  return <Landing evidence={landingEvidence} />;
}
