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

export function ProfitBarChart({ data }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="#E5E2DC" />
        <XAxis dataKey="month" tick={{ fontSize: 12 }} />
        <YAxis tick={{ fontSize: 11 }} />
        <Tooltip formatter={(val) => formatVnd(val)} />
        <Legend />
        <Bar dataKey="revenue" name="Doanh thu thuần" fill="#111111" />
        <Bar dataKey="cogs" name="Giá vốn ròng" fill="#858585" />
        <Bar dataKey="profit" name="Lợi nhuận gộp" fill="#B49B72" />
      </BarChart>
    </ResponsiveContainer>
  );
}
