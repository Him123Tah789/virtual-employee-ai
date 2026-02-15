import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { 
  Video, 
  Palette, 
  FileText, 
  CheckCircle, 
  Clock, 
  AlertCircle,
  TrendingUp,
  Activity,
  Plus
} from 'lucide-react';
import { jobsAPI, brandsAPI, healthAPI } from '../api/client';

export default function Dashboard() {
  const [stats, setStats] = useState({
    jobs: { total: 0, completed: 0, pending: 0, failed: 0 },
    brands: 0,
    queueStats: {}
  });
  const [recentJobs, setRecentJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [health, setHealth] = useState(null);

  useEffect(() => {
    loadDashboardData();
  }, []);

  const loadDashboardData = async () => {
    try {
      const [jobsRes, brandsRes, queueRes, healthRes] = await Promise.all([
        jobsAPI.list({ limit: 5 }),
        brandsAPI.list({ limit: 1 }),
        jobsAPI.getQueueStats(),
        healthAPI.check()
      ]);

      const jobs = jobsRes.data.jobs || [];
      setRecentJobs(jobs);
      
      setStats({
        jobs: {
          total: jobsRes.data.total || 0,
          completed: jobs.filter(j => j.status === 'completed').length,
          pending: jobs.filter(j => j.status === 'queued' || j.status === 'running').length,
          failed: jobs.filter(j => j.status === 'failed').length
        },
        brands: brandsRes.data.total || 0,
        queueStats: queueRes.data.stats || {}
      });
      
      setHealth(healthRes.data);
    } catch (error) {
      console.error('Failed to load dashboard data:', error);
    } finally {
      setLoading(false);
    }
  };

  const statCards = [
    { 
      label: 'Total Jobs', 
      value: stats.jobs.total, 
      icon: Video, 
      color: 'bg-blue-500',
      link: '/jobs'
    },
    { 
      label: 'Completed', 
      value: stats.jobs.completed, 
      icon: CheckCircle, 
      color: 'bg-green-500',
      link: '/jobs?status=completed'
    },
    { 
      label: 'In Progress', 
      value: stats.jobs.pending, 
      icon: Clock, 
      color: 'bg-yellow-500',
      link: '/jobs?status=queued'
    },
    { 
      label: 'Failed', 
      value: stats.jobs.failed, 
      icon: AlertCircle, 
      color: 'bg-red-500',
      link: '/jobs?status=failed'
    }
  ];

  const getStatusColor = (status) => {
    switch (status) {
      case 'completed': return 'bg-green-100 text-green-700';
      case 'running': return 'bg-blue-100 text-blue-700';
      case 'queued': return 'bg-yellow-100 text-yellow-700';
      case 'failed': return 'bg-red-100 text-red-700';
      default: return 'bg-gray-100 text-gray-700';
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>
          <p className="text-gray-500 mt-1">Overview of your video production pipeline</p>
        </div>
        <Link
          to="/jobs/new"
          className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg
                   hover:bg-indigo-700 transition-colors font-medium"
        >
          <Plus className="w-5 h-5" />
          New Job
        </Link>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map(({ label, value, icon: Icon, color, link }) => (
          <Link
            key={label}
            to={link}
            className="bg-white rounded-xl shadow-sm p-6 hover:shadow-md transition-shadow"
          >
            <div className="flex items-center gap-4">
              <div className={`w-12 h-12 ${color} rounded-lg flex items-center justify-center`}>
                <Icon className="w-6 h-6 text-white" />
              </div>
              <div>
                <p className="text-2xl font-bold text-gray-900">{value}</p>
                <p className="text-sm text-gray-500">{label}</p>
              </div>
            </div>
          </Link>
        ))}
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Jobs */}
        <div className="lg:col-span-2 bg-white rounded-xl shadow-sm">
          <div className="p-6 border-b border-gray-100">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-gray-900">Recent Jobs</h2>
              <Link to="/jobs" className="text-sm text-indigo-600 hover:underline">
                View all
              </Link>
            </div>
          </div>
          <div className="divide-y divide-gray-100">
            {recentJobs.length === 0 ? (
              <div className="p-6 text-center text-gray-500">
                <Video className="w-12 h-12 mx-auto mb-3 text-gray-300" />
                <p>No jobs yet. Create your first video job!</p>
              </div>
            ) : (
              recentJobs.map((job) => (
                <Link
                  key={job.id}
                  to={`/jobs/${job.id}`}
                  className="flex items-center gap-4 p-4 hover:bg-gray-50 transition-colors"
                >
                  <div className="w-10 h-10 bg-indigo-100 rounded-lg flex items-center justify-center">
                    <Video className="w-5 h-5 text-indigo-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">
                      {job.input_manifest_json?.product?.title || `Job ${job.id.slice(0, 8)}`}
                    </p>
                    <p className="text-xs text-gray-500">
                      {new Date(job.created_at).toLocaleDateString()}
                    </p>
                  </div>
                  <span className={`px-2 py-1 text-xs font-medium rounded-full ${getStatusColor(job.status)}`}>
                    {job.status}
                  </span>
                </Link>
              ))
            )}
          </div>
        </div>

        {/* System Health */}
        <div className="bg-white rounded-xl shadow-sm">
          <div className="p-6 border-b border-gray-100">
            <h2 className="text-lg font-semibold text-gray-900">System Status</h2>
          </div>
          <div className="p-6 space-y-4">
            {health && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-gray-600">API Status</span>
                  <span className={`flex items-center gap-1 text-sm font-medium ${
                    health.status === 'healthy' ? 'text-green-600' : 'text-red-600'
                  }`}>
                    <Activity className="w-4 h-4" />
                    {health.status}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-gray-600">Database</span>
                  <span className={`text-sm font-medium ${
                    health.services?.database?.status === 'healthy' ? 'text-green-600' : 'text-red-600'
                  }`}>
                    {health.services?.database?.status || 'unknown'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-gray-600">Queues</span>
                  <span className="text-sm font-medium text-green-600">
                    {health.services?.queues?.summary}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-gray-600">Version</span>
                  <span className="text-sm font-medium text-gray-900">
                    {health.version}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Link
          to="/jobs/new"
          className="flex items-center gap-4 p-4 bg-white rounded-xl shadow-sm hover:shadow-md transition-shadow"
        >
          <div className="w-12 h-12 bg-indigo-100 rounded-lg flex items-center justify-center">
            <Video className="w-6 h-6 text-indigo-600" />
          </div>
          <div>
            <p className="font-medium text-gray-900">Create Video Job</p>
            <p className="text-sm text-gray-500">Start a new video production</p>
          </div>
        </Link>
        <Link
          to="/brands/new"
          className="flex items-center gap-4 p-4 bg-white rounded-xl shadow-sm hover:shadow-md transition-shadow"
        >
          <div className="w-12 h-12 bg-purple-100 rounded-lg flex items-center justify-center">
            <Palette className="w-6 h-6 text-purple-600" />
          </div>
          <div>
            <p className="font-medium text-gray-900">Add Brand</p>
            <p className="text-sm text-gray-500">Configure brand settings</p>
          </div>
        </Link>
        <Link
          to="/templates"
          className="flex items-center gap-4 p-4 bg-white rounded-xl shadow-sm hover:shadow-md transition-shadow"
        >
          <div className="w-12 h-12 bg-green-100 rounded-lg flex items-center justify-center">
            <FileText className="w-6 h-6 text-green-600" />
          </div>
          <div>
            <p className="font-medium text-gray-900">View Templates</p>
            <p className="text-sm text-gray-500">Browse video templates</p>
          </div>
        </Link>
      </div>
    </div>
  );
}
