"""Price-taking counterfactuals quoted on the same exogenous hourly pool snapshots."""
import json
from shutil import copyfile
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parent
s = json.loads((ROOT / 'data/synthetic_24h_stress_scenario.json').read_text())
out = ROOT / 'output'
out.mkdir(exist_ok=True)
x, y = s['initial_usdc'], s['initial_weth']
market = []
events = {e['hour']: e for e in s['events']}
dex = 1 - s['dex_bps'] / 10000
for h in range(1, s['hours'] + 1):
    e = events.get(h, {})
    fraction = e.get('remove_fraction', 0)
    sold = e.get('sell_weth', 0)
    x, y = x * (1 - fraction), y * (1 - fraction)
    x -= x * sold * dex / (y + sold * dex)
    y += sold
    market.append((x, y))


def replay(guarded):
    cash, units = s['budget_usdc'], 0
    bx, by = s['initial_usdc'], s['initial_weth']
    peak, drawdown = cash, 0
    paused, quiet = False, 0
    slips, navs = [], [cash]
    for h, (x, y) in enumerate(market, 1):
        depth_breach = min(1-x/bx, 1-y/by) >= s['pause_drop']
        whale_sell = events.get(h, {}).get('sell_weth', 0) >= s['whale_sell_weth']
        if guarded and not paused and (depth_breach or whale_sell):
            paused, quiet = True, 0
        if paused:
            quiet = 0 if h in events else quiet + 1
            if quiet >= s['review_quiet_hours']:
                paused, bx, by = False, x, y
        if not paused:
            gross = s['order_usdc']
            effective = gross * (1 - s['protocol_bps'] / 10000) * dex
            bought = y * effective / (x + effective)
            slips.append(100 * (1 - bought / (effective*y/x)))
            units += bought
            cash -= gross
        nav = cash + units*x/y
        navs.append(nav)
        peak = max(peak, nav)
        drawdown = max(drawdown, 100 * (1-nav/peak))
    return [len(slips), s['hours']-len(slips), mean(slips),
            (s['budget_usdc']-cash)/units, cash, navs[-1], drawdown], navs


blind, a = replay(False)
guardian, b = replay(True)
labels = ['成交笔数','跳过次数','平均成交滑点 (%)','平均建仓成本 (USDC/WETH)',
          '剩余现金 (USDC)','期末净值 (USDC)','最大回撤 (%)']
rows = [[k, round(i, 5), round(j, 5), round(j-i, 5)] for k,i,j in zip(labels,blind,guardian)]
table = '| 指标 | Blind DCA | Guardian | Guardian − Blind |\n|---|---:|---:|---:|\n'
table += '\n'.join('| ' + ' | '.join(map(str,r)) + ' |' for r in rows)
notes = ('双方按相同小时快照独立报价，订单对后续市场的影响忽略。滑点相对扣除两项费用后的现货报价。'
         '每笔按 100 USDC 毛额建仓，期末按同一外部事件流的末次池价估值。'
         '模拟人工复核在连续三个无外部冲击的小时后恢复并重锚，仅使用当时已知数据。'
         '最大回撤按小时末净值（含初始现金）计算，差值单位为百分点。急跌后若迅速 V 型反转，跳过低价买入可能跑输 Blind DCA。')
(out/'ab_comparison_summary.md').write_text('## 24 小时合成压力场景\n\n'+table+'\n\n'+notes+'\n')
(out/'metrics.json').write_text(json.dumps({'rows':rows,'method':notes,'blind_nav':a,'guardian_nav':b,'events':s['events']},ensure_ascii=False,indent=2))
lo, hi = min(a+b)-10, max(a+b)+10
def points(vals):
    return ' '.join(f'{64+i*26},{228-(v-lo)/(hi-lo)*180:.2f}' for i,v in enumerate(vals))
svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 736 282"><rect width="736" height="282" fill="#102d35"/>',
       '<g fill="#eef6f4" font-family="sans-serif" font-size="13"><text x="18" y="25">Portfolio NAV · USDC</text><text x="480" y="25" fill="#ffb765">Blind DCA</text><text x="600" y="25" fill="#67e5c6">Guardian</text>']
for i in range(4):
    v = lo+(hi-lo)*i/3
    y = 228-i*60
    svg.append(f'<text x="16" y="{y}">{v:.0f}</text><path stroke="#39565d" d="M64 {y}H688"/>')
for vals,color in [(a,'#ffb765'),(b,'#67e5c6')]:
    svg.append(f'<polyline fill="none" stroke="{color}" stroke-width="3" points="{points(vals)}"/>')
svg.append('<text x="63" y="260">0 h</text><text x="358" y="260">12 h</text><text x="660" y="260">24 h</text></g></svg>')
(out/'ab_comparison_chart.svg').write_text(''.join(svg))
try:
    import matplotlib.pyplot as plt
except ImportError:
    pass
else:
    for values,label in [(a,'Blind DCA'),(b,'Guardian')]:
        plt.plot(values,label=label)
    plt.legend()
    plt.xlabel('Hour')
    plt.ylabel('NAV (USDC)')
    plt.savefig(out/'ab_comparison_chart.png')
public = ROOT.parent / 'frontend/public/analytics'
public.mkdir(parents=True, exist_ok=True)
for artifact in out.iterdir():
    if artifact.name.startswith('ab_comparison_') or artifact.name == 'metrics.json':
        copyfile(artifact, public / artifact.name)
print(table)
