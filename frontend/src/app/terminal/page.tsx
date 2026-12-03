import { WorkstationPrototype } from "../prototype/WorkstationPrototype";
import "../prototype/prototype.css";

export const metadata = {
  title: "Strategy Workstation · ChainSentry",
  description:
    "Configure, stress-test and audit risk-guarded DeFi strategies on Base. Review wallet permissions and monitoring before publication.",
};

export default function Terminal() {
  return <WorkstationPrototype />;
}
