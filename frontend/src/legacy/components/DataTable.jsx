import React from 'react';
import { Inbox } from 'lucide-react';

const DataTable = ({ columns, data, actions }) => {
  return (
    <div style={styles.wrapper}>
      <div style={styles.tableContainer}>
        <table style={styles.table}>
          <thead>
            <tr>
              {columns.map((col, i) => (
                <th key={i} style={{
                  ...styles.th,
                  ...(i === 0 ? styles.thFirst : {}),
                  ...(i === columns.length - 1 && !actions ? styles.thLast : {}),
                }}>
                  {col.header}
                </th>
              ))}
              {actions && (
                <th style={{ ...styles.th, ...styles.thLast, textAlign: 'right' }}>
                  Actions
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {data.length > 0 ? (
              data.map((row, ri) => (
                <tr key={ri} style={styles.tr}>
                  {columns.map((col, ci) => (
                    <td key={ci} style={{
                      ...styles.td,
                      ...(ci === 0 ? styles.tdFirst : {}),
                      ...(ci === columns.length - 1 && !actions ? styles.tdLast : {}),
                    }}>
                      {col.render ? col.render(row) : row[col.accessor]}
                    </td>
                  ))}
                  {actions && (
                    <td style={{ ...styles.td, ...styles.tdLast, textAlign: 'right' }}>
                      <div style={styles.actionsCell}>
                        {actions(row)}
                      </div>
                    </td>
                  )}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={columns.length + (actions ? 1 : 0)} style={styles.emptyCell}>
                  <div style={styles.emptyState}>
                    <div style={styles.emptyIcon}>
                      <Inbox size={24} color="#64748b" />
                    </div>
                    <p style={styles.emptyTitle}>No data available</p>
                    <p style={styles.emptySub}>Records will appear here once added</p>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const styles = {
  wrapper: {
    background: '#1a2236',
    borderRadius: 16,
    border: '1px solid rgba(148,163,184,0.08)',
    overflow: 'hidden',
  },
  tableContainer: {
    overflowX: 'auto',
  },
  table: {
    width: '100%',
    borderCollapse: 'separate',
    borderSpacing: 0,
  },
  th: {
    padding: '13px 18px',
    textAlign: 'left',
    fontSize: 11,
    fontWeight: 700,
    color: '#94a3b8',
    textTransform: 'uppercase',
    letterSpacing: '0.07em',
    background: 'rgba(0,0,0,0.2)',
    borderBottom: '1px solid rgba(148,163,184,0.08)',
    whiteSpace: 'nowrap',
  },
  thFirst: { paddingLeft: 24 },
  thLast:  { paddingRight: 24 },
  tr: {
    transition: 'background 0.12s ease',
  },
  td: {
    padding: '14px 18px',
    fontSize: 13.5,
    color: '#94a3b8',
    borderBottom: '1px solid rgba(148,163,184,0.05)',
    whiteSpace: 'nowrap',
    verticalAlign: 'middle',
  },
  tdFirst: {
    paddingLeft: 24,
    fontWeight: 500,
    color: '#e2e8f0',
  },
  tdLast: { paddingRight: 24 },
  actionsCell: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  emptyCell: {
    padding: 0,
  },
  emptyState: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '52px 24px',
    textAlign: 'center',
  },
    emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 14,
    background: 'rgba(255,255,255,0.05)',
    border: '1px solid rgba(148,163,184,0.15)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
    color: '#64748b',
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: 600,
    color: '#94a3b8',
    margin: '0 0 4px',
  },
  emptySub: {
    fontSize: 12,
    color: '#64748b',
    margin: 0,
  },
};

export default DataTable;
