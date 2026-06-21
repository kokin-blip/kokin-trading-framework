import { useEffect, useRef, useState } from 'react';
import {
  createChart,
  ColorType,
  LineSeries,
  type IChartApi,
  type ISeriesApi,
  type LineData,
} from 'lightweight-charts';
import type { TokenHistoryPoint } from '../../../ipc-types';

interface Props {
  mint: string;
}

export function PriceChart({ mint }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const [empty, setEmpty] = useState(false);

  // Create chart once
  useEffect(() => {
    if (!containerRef.current) return;

    const chart = createChart(containerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: 'rgba(90,138,98,0.8)',
        fontFamily: "'Geist Variable','Geist',system-ui,sans-serif",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(16,185,129,0.06)' },
        horzLines: { color: 'rgba(16,185,129,0.06)' },
      },
      crosshair: {
        vertLine: { color: 'rgba(16,185,129,0.3)', labelBackgroundColor: '#0b160d' },
        horzLine: { color: 'rgba(16,185,129,0.3)', labelBackgroundColor: '#0b160d' },
      },
      rightPriceScale: { borderColor: 'rgba(16,185,129,0.1)' },
      timeScale: {
        borderColor: 'rgba(16,185,129,0.1)',
        timeVisible: true,
        secondsVisible: false,
      },
      height: 180,
    });

    const series = chart.addSeries(LineSeries, {
      color: '#10b981',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: true,
    });

    chartRef.current = chart;
    seriesRef.current = series;

    const ro = new ResizeObserver(() => {
      if (containerRef.current) {
        chart.applyOptions({ width: containerRef.current.clientWidth });
      }
    });
    if (containerRef.current) ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  // Load data when mint changes
  useEffect(() => {
    if (!seriesRef.current) return;
    setEmpty(false);

    void window.pumpdeck.getTokenHistory(mint).then((points: TokenHistoryPoint[]) => {
      const data: LineData[] = points
        .filter((p) => p.priceSol !== null)
        .map((p) => ({
          time: Math.floor(p.observedAt / 1000) as LineData['time'],
          value: p.priceSol!,
        }));

      if (data.length < 2) {
        setEmpty(true);
        seriesRef.current?.setData([]);
        return;
      }

      seriesRef.current?.setData(data);
      chartRef.current?.timeScale().fitContent();
    });
  }, [mint]);

  return (
    <div>
      <h4 style={{ margin: '0 0 0.625rem', fontSize: '0.7rem', color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
        Price (SOL)
      </h4>
      <div style={{ position: 'relative', borderRadius: '0.75rem', overflow: 'hidden', background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
        <div ref={containerRef} style={{ width: '100%' }} />
        {empty && (
          <div style={{
            position: 'absolute', inset: 0, display: 'flex', alignItems: 'center',
            justifyContent: 'center', fontSize: '0.75rem', color: 'var(--text-dim)',
          }}>
            Not enough price data yet
          </div>
        )}
      </div>
    </div>
  );
}
