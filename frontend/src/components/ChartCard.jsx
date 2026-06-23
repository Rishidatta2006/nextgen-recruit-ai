import React from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { Line, Bar, Doughnut, Pie } from 'react-chartjs-2';

// Register Chart.js components
ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

const ChartCard = ({ title, type = 'line', data, options = {}, subtitle }) => {
  const defaultOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        display: type === 'doughnut' || type === 'pie',
        position: 'bottom',
        labels: {
          padding: 20,
          usePointStyle: true,
          pointStyle: 'circle',
          font: {
            size: 12,
            family: "'Inter', sans-serif",
          },
          color: '#64748b',
        },
      },
      tooltip: {
        backgroundColor: '#0f172a',
        titleColor: '#f1f5f9',
        bodyColor: '#94a3b8',
        borderColor: 'rgba(255, 255, 255, 0.1)',
        borderWidth: 1,
        padding: 12,
        cornerRadius: 10,
        titleFont: {
          size: 13,
          weight: 600,
        },
        bodyFont: {
          size: 12,
        },
      },
    },
    scales: type !== 'doughnut' && type !== 'pie' ? {
      x: {
        grid: {
          display: false,
        },
        ticks: {
          color: '#94a3b8',
          font: {
            size: 11,
          },
        },
        border: {
          display: false,
        },
      },
      y: {
        grid: {
          color: 'rgba(0, 0, 0, 0.04)',
        },
        ticks: {
          color: '#94a3b8',
          font: {
            size: 11,
          },
        },
        border: {
          display: false,
        },
      },
    } : undefined,
    ...options,
  };

  const renderChart = () => {
    const chartStyle = { height: 260 };

    switch (type) {
      case 'line':
        return <div style={chartStyle}><Line data={data} options={defaultOptions} /></div>;
      case 'bar':
        return <div style={chartStyle}><Bar data={data} options={defaultOptions} /></div>;
      case 'doughnut':
        return <div style={chartStyle}><Doughnut data={data} options={defaultOptions} /></div>;
      case 'pie':
        return <div style={chartStyle}><Pie data={data} options={defaultOptions} /></div>;
      default:
        return <div style={chartStyle}><Line data={data} options={defaultOptions} /></div>;
    }
  };

  return (
    <div style={styles.card}>
      <div style={styles.header}>
        <div>
          <h3 style={styles.title}>{title}</h3>
          {subtitle && <p style={styles.subtitle}>{subtitle}</p>}
        </div>
      </div>
      <div style={styles.chartWrapper}>
        {renderChart()}
      </div>
    </div>
  );
};

const styles = {
  card: {
    background: '#ffffff',
    borderRadius: 16,
    border: '1px solid #e5e7eb',
    padding: '20px 24px',
    boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
  },
  header: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  title: {
    fontSize: 15,
    fontWeight: 600,
    color: '#0f172a',
    margin: 0,
    letterSpacing: '-0.01em',
  },
  subtitle: {
    fontSize: 13,
    color: '#64748b',
    margin: '4px 0 0',
  },
  chartWrapper: {
    position: 'relative',
  },
};

export default ChartCard;
