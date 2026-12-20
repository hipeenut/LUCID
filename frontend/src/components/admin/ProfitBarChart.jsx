import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import { formatVnd } from '../../utils/format.js';

function formatVndAxis(value) {
  const num = Number(value || 0);
  const abs = Math.abs(num);
  if (abs >= 1_000_000_000) {
    const v = (num / 1_000_000_000).toFixed(abs >= 10_000_000_000 ? 0 : 1).replace(/\.0$/, '').replace('.', ',');
    return `${v} tỷ`;
  }
  if (abs >= 1_000_000) {
    const v = (num / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1).replace(/\.0$/, '').replace('.', ',');
    return `${v} tr`;
  }
  if (abs >= 1_000) {
    return `${Math.round(num / 1_000)} k`;
  }
  return String(num);
}

export function ProfitBarChart({ data }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#E5E2DC" />
        <XAxis dataKey="month" tick={{ fontSize: 12 }} />
        <YAxis width={64} tick={{ fontSize: 11 }} tickFormatter={formatVndAxis} />
        <Tooltip formatter={(val) => formatVnd(val)} />
        <Legend />
        <Bar dataKey="revenue" name="Doanh thu thuần" fill="#111111" />
        <Bar dataKey="cogs" name="Giá vốn ròng" fill="#858585" />
        <Bar dataKey="profit" name="Lợi nhuận gộp" fill="#B49B72" />
      </BarChart>
    </ResponsiveContainer>
  );
}
