import React from 'react';
import ChartCard from '../../components/ChartCard';

const PlatformAnalytics = () => {
  const applicationsPerMonth = {
    labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
    datasets: [
      {
        label: 'Applications',
        data: [1500, 2200, 1800, 3100, 4200, 4500],
        borderColor: '#2563EB',
        backgroundColor: '#2563EB',
        tension: 0.4,
      },
    ]
  };

  const demandedSkills = {
    labels: ['React', 'Python', 'Node.js', 'AWS', 'SQL'],
    datasets: [
      {
        label: 'Job Postings mentioning skill',
        data: [350, 420, 280, 210, 390],
        backgroundColor: '#6366F1',
        borderRadius: 4,
      }
    ]
  };

  const examSuccess = {
    labels: ['Passed', 'Failed'],
    datasets: [
      {
        label: 'Exam Outcomes',
        data: [65, 35],
        backgroundColor: ['#22C55E', '#EF4444'],
        borderWidth: 0,
      }
    ]
  };

  const globalHiringFunnel = {
    labels: ['Registered Users', 'Completed Profiles', 'Applied to Job', 'Passed Exam', 'Hired'],
    datasets: [
      {
        label: 'Candidates',
        data: [15000, 12000, 8500, 3200, 450],
        backgroundColor: [
          '#64748B',
          '#6366F1',
          '#2563EB',
          '#8B5CF6',
          '#22C55E'
        ],
        borderWidth: 0,
      }
    ]
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold text-text mb-1">Platform Analytics</h1>
        <p className="text-muted text-sm">Deep insights into macro system trends and hiring metrics.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard 
          title="Applications per Month" 
          type="line" 
          data={applicationsPerMonth} 
          options={{ scales: { y: { beginAtZero: true } } }}
        />
        
        <ChartCard 
          title="Most Demanded Skills" 
          type="bar" 
          data={demandedSkills} 
          options={{ scales: { y: { beginAtZero: true } } }}
        />
        
        <ChartCard 
          title="Global Hiring Funnel" 
          type="bar" 
          data={globalHiringFunnel} 
          options={{ indexAxis: 'y', scales: { x: { display: false }, y: { grid: { display: false } } } }}
        />
        
        <ChartCard 
          title="Average Exam Success Rate" 
          type="doughnut" 
          data={examSuccess} 
          options={{ maintainAspectRatio: false }}
        />
      </div>
    </div>
  );
};

export default PlatformAnalytics;
