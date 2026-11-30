import "./style.css";
export const metadata = {
  title: "Strategy Guardian · 风控工作台",
  description: "Run 003 双链执行证据与受控测试池",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
