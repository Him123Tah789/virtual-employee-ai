import React, { useState, useEffect, useCallback } from 'react';
import { 
  Video, BarChart3, Megaphone, Store, Activity, 
  Clock, CheckCircle, XCircle, Loader, RefreshCw,
  Play, Pause, Settings, Home, List, Bell
} from 'lucide-react';
import { io } from 'socket.io-client';

const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:3000';

// Socket connection
let socket = null;

function App() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [agents, setAgents] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [queueStats, setQueueStats] = useState({});
  const [isConnected, setIsConnected] = useState(false);
  const [loading, setLoading] = useState(true);

  // Initialize socket connection
  useEffect(() => {
    socket = io(API_URL);
    
    socket.on('connect', () => {
      setIsConnected(true);
      console.log('Connected to server');
    });

    socket.on('disconnect', () => {
      setIsConnected(false);
      console.log('Disconnected from server');
    });

    socket.on('agent:task:progress', (data) => {
      setTasks(prev => prev.map(task => 
        task.id === data.taskId 
          ? { ...task, progress: data.progress, progressMessage: data.message }
          : task
      ));
    });

    socket.on('agent:task:completed', (data) => {
      setTasks(prev => prev.map(task => 
        task.id === data.task.id 
          ? { ...task, status: 'completed', result: data.task.result }
          : task
      ));
      fetchData();
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  // Fetch data
  const fetchData = useCallback(async () => {
    try {
      const [agentsRes, tasksRes, statsRes] = await Promise.all([
        fetch(`${API_URL}/api/agents/status`).then(r => r.json()),
        fetch(`${API_URL}/api/tasks?limit=20`).then(r => r.json()),
        fetch(`${API_URL}/api/tasks/queues/stats`).then(r => r.json())
      ]);

      setAgents(Object.entries(agentsRes.status || {}).map(([type, data]) => ({
        type,
        ...data
      })));
      setTasks(tasksRes.tasks || []);
      setQueueStats(statsRes.stats || {});
      setLoading(false);
    } catch (error) {
      console.error('Failed to fetch data:', error);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 10000);
    return () => clearInterval(interval);
  }, [fetchData]);

  const getAgentIcon = (type) => {
    const icons = {
      video: Video,
      analysis: BarChart3,
      advertising: Megaphone,
      shopify: Store
    };
    return icons[type] || Activity;
  };

  const getStatusColor = (status) => {
    const colors = {
      idle: 'bg-green-500',
      working: 'bg-yellow-500',
      error: 'bg-red-500',
      queued: 'bg-blue-500',
      processing: 'bg-yellow-500',
      completed: 'bg-green-500',
      failed: 'bg-red-500'
    };
    return colors[status] || 'bg-gray-500';
  };

  const formatDuration = (ms) => {
    if (!ms) return '-';
    const seconds = Math.floor(ms / 1000);
    if (seconds < 60) return `${seconds}s`;
    const minutes = Math.floor(seconds / 60);
    return `${minutes}m ${seconds % 60}s`;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="text-center">
          <Loader className="w-12 h-12 text-blue-500 animate-spin mx-auto" />
          <p className="mt-4 text-slate-400">Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-900 text-white">
      {/* Sidebar */}
      <aside className="fixed left-0 top-0 h-full w-64 bg-slate-800 border-r border-slate-700 p-4">
        <div className="flex items-center gap-3 mb-8">
          <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-purple-600 rounded-lg flex items-center justify-center">
            <Activity className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-bold text-lg">Virtual Employee</h1>
            <p className="text-xs text-slate-400">AI Dashboard</p>
          </div>
        </div>

        <nav className="space-y-2">
          {[
            { id: 'dashboard', icon: Home, label: 'Dashboard' },
            { id: 'agents', icon: Activity, label: 'Agents' },
            { id: 'tasks', icon: List, label: 'Tasks' },
            { id: 'video', icon: Video, label: 'Video Studio' },
            { id: 'settings', icon: Settings, label: 'Settings' }
          ].map(item => (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${
                activeTab === item.id 
                  ? 'bg-blue-600 text-white' 
                  : 'text-slate-400 hover:bg-slate-700 hover:text-white'
              }`}
            >
              <item.icon className="w-5 h-5" />
              {item.label}
            </button>
          ))}
        </nav>

        <div className="absolute bottom-4 left-4 right-4">
          <div className={`flex items-center gap-2 px-3 py-2 rounded-lg ${
            isConnected ? 'bg-green-900/30 text-green-400' : 'bg-red-900/30 text-red-400'
          }`}>
            <div className={`w-2 h-2 rounded-full ${isConnected ? 'bg-green-500' : 'bg-red-500'}`} />
            <span className="text-sm">{isConnected ? 'Connected' : 'Disconnected'}</span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="ml-64 p-8">
        {/* Header */}
        <header className="flex items-center justify-between mb-8">
          <div>
            <h2 className="text-2xl font-bold capitalize">{activeTab}</h2>
            <p className="text-slate-400">Monitor and manage your AI agents</p>
          </div>
          <div className="flex items-center gap-4">
            <button 
              onClick={fetchData}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors"
            >
              <RefreshCw className="w-5 h-5" />
            </button>
            <button className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors relative">
              <Bell className="w-5 h-5" />
              <span className="absolute top-0 right-0 w-2 h-2 bg-red-500 rounded-full" />
            </button>
          </div>
        </header>

        {/* Dashboard Content */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            {/* Stats Grid */}
            <div className="grid grid-cols-4 gap-4">
              {Object.entries(queueStats).map(([type, stats]) => (
                <div key={type} className="bg-slate-800 rounded-xl p-6 border border-slate-700">
                  <div className="flex items-center justify-between mb-4">
                    {React.createElement(getAgentIcon(type), { className: 'w-8 h-8 text-blue-400' })}
                    <span className={`px-2 py-1 rounded text-xs ${
                      stats.active > 0 ? 'bg-yellow-900/50 text-yellow-400' : 'bg-green-900/50 text-green-400'
                    }`}>
                      {stats.active > 0 ? 'Processing' : 'Idle'}
                    </span>
                  </div>
                  <h3 className="font-semibold capitalize mb-2">{type}</h3>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <p className="text-slate-400">Queued</p>
                      <p className="font-semibold">{stats.waiting || 0}</p>
                    </div>
                    <div>
                      <p className="text-slate-400">Completed</p>
                      <p className="font-semibold text-green-400">{stats.completed || 0}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Agent Status */}
            <div className="bg-slate-800 rounded-xl border border-slate-700">
              <div className="px-6 py-4 border-b border-slate-700">
                <h3 className="font-semibold">Agent Status</h3>
              </div>
              <div className="divide-y divide-slate-700">
                {agents.map(agent => (
                  <div key={agent.type} className="px-6 py-4 flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      {React.createElement(getAgentIcon(agent.type), { className: 'w-6 h-6 text-slate-400' })}
                      <div>
                        <p className="font-medium">{agent.name}</p>
                        <p className="text-sm text-slate-400">{agent.capabilities?.length || 0} capabilities</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <p className="text-sm">Success Rate</p>
                        <p className="font-semibold text-green-400">{agent.successRate || 100}%</p>
                      </div>
                      <div className={`w-3 h-3 rounded-full ${getStatusColor(agent.status)}`} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Recent Tasks */}
            <div className="bg-slate-800 rounded-xl border border-slate-700">
              <div className="px-6 py-4 border-b border-slate-700 flex items-center justify-between">
                <h3 className="font-semibold">Recent Tasks</h3>
                <button 
                  onClick={() => setActiveTab('tasks')}
                  className="text-sm text-blue-400 hover:text-blue-300"
                >
                  View All
                </button>
              </div>
              <div className="divide-y divide-slate-700">
                {tasks.slice(0, 5).map(task => (
                  <div key={task._id} className="px-6 py-4 flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      {React.createElement(getAgentIcon(task.agentType), { className: 'w-5 h-5 text-slate-400' })}
                      <div>
                        <p className="font-medium">{task.type}</p>
                        <p className="text-sm text-slate-400">
                          {new Date(task.createdAt).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      {task.status === 'processing' && task.progress !== undefined && (
                        <div className="w-32 bg-slate-700 rounded-full h-2">
                          <div 
                            className="bg-blue-500 h-2 rounded-full transition-all"
                            style={{ width: `${task.progress}%` }}
                          />
                        </div>
                      )}
                      <span className={`px-3 py-1 rounded-full text-xs ${
                        task.status === 'completed' ? 'bg-green-900/50 text-green-400' :
                        task.status === 'failed' ? 'bg-red-900/50 text-red-400' :
                        task.status === 'processing' ? 'bg-yellow-900/50 text-yellow-400' :
                        'bg-blue-900/50 text-blue-400'
                      }`}>
                        {task.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Tasks Tab */}
        {activeTab === 'tasks' && (
          <div className="bg-slate-800 rounded-xl border border-slate-700">
            <div className="px-6 py-4 border-b border-slate-700">
              <h3 className="font-semibold">All Tasks</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-slate-700/50">
                  <tr>
                    <th className="px-6 py-3 text-left text-sm font-medium text-slate-400">ID</th>
                    <th className="px-6 py-3 text-left text-sm font-medium text-slate-400">Agent</th>
                    <th className="px-6 py-3 text-left text-sm font-medium text-slate-400">Type</th>
                    <th className="px-6 py-3 text-left text-sm font-medium text-slate-400">Status</th>
                    <th className="px-6 py-3 text-left text-sm font-medium text-slate-400">Progress</th>
                    <th className="px-6 py-3 text-left text-sm font-medium text-slate-400">Created</th>
                    <th className="px-6 py-3 text-left text-sm font-medium text-slate-400">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-700">
                  {tasks.map(task => (
                    <tr key={task._id} className="hover:bg-slate-700/30">
                      <td className="px-6 py-4 text-sm font-mono text-slate-400">
                        {task._id?.substring(0, 8)}...
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          {React.createElement(getAgentIcon(task.agentType), { className: 'w-4 h-4' })}
                          <span className="capitalize">{task.agentType}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-sm">{task.type}</td>
                      <td className="px-6 py-4">
                        <span className={`px-2 py-1 rounded text-xs ${
                          task.status === 'completed' ? 'bg-green-900/50 text-green-400' :
                          task.status === 'failed' ? 'bg-red-900/50 text-red-400' :
                          task.status === 'processing' ? 'bg-yellow-900/50 text-yellow-400' :
                          'bg-blue-900/50 text-blue-400'
                        }`}>
                          {task.status}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        {task.status === 'processing' ? (
                          <div className="flex items-center gap-2">
                            <div className="w-20 bg-slate-700 rounded-full h-1.5">
                              <div 
                                className="bg-blue-500 h-1.5 rounded-full"
                                style={{ width: `${task.progress || 0}%` }}
                              />
                            </div>
                            <span className="text-xs text-slate-400">{task.progress || 0}%</span>
                          </div>
                        ) : (
                          <span className="text-slate-500">-</span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-sm text-slate-400">
                        {new Date(task.createdAt).toLocaleString()}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          {task.status === 'failed' && (
                            <button className="p-1 hover:bg-slate-700 rounded">
                              <RefreshCw className="w-4 h-4 text-yellow-400" />
                            </button>
                          )}
                          {task.status === 'queued' && (
                            <button className="p-1 hover:bg-slate-700 rounded">
                              <XCircle className="w-4 h-4 text-red-400" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Video Studio Tab */}
        {activeTab === 'video' && (
          <div className="space-y-6">
            <div className="bg-slate-800 rounded-xl border border-slate-700 p-6">
              <h3 className="font-semibold mb-4">Create New Video</h3>
              <VideoStudioForm />
            </div>
          </div>
        )}

        {/* Agents Tab */}
        {activeTab === 'agents' && (
          <div className="grid grid-cols-2 gap-6">
            {agents.map(agent => (
              <div key={agent.type} className="bg-slate-800 rounded-xl border border-slate-700 p-6">
                <div className="flex items-start justify-between mb-4">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 bg-slate-700 rounded-lg flex items-center justify-center">
                      {React.createElement(getAgentIcon(agent.type), { className: 'w-6 h-6 text-blue-400' })}
                    </div>
                    <div>
                      <h3 className="font-semibold">{agent.name}</h3>
                      <p className="text-sm text-slate-400 capitalize">{agent.type} Agent</p>
                    </div>
                  </div>
                  <div className={`w-3 h-3 rounded-full ${getStatusColor(agent.status)}`} />
                </div>
                
                <div className="space-y-3">
                  <div>
                    <p className="text-sm text-slate-400 mb-2">Capabilities</p>
                    <div className="flex flex-wrap gap-2">
                      {(agent.capabilities || []).slice(0, 6).map(cap => (
                        <span key={cap} className="px-2 py-1 bg-slate-700 rounded text-xs">
                          {cap}
                        </span>
                      ))}
                      {(agent.capabilities || []).length > 6 && (
                        <span className="px-2 py-1 bg-slate-700 rounded text-xs text-slate-400">
                          +{agent.capabilities.length - 6} more
                        </span>
                      )}
                    </div>
                  </div>
                  
                  <div className="grid grid-cols-2 gap-4 pt-4 border-t border-slate-700">
                    <div>
                      <p className="text-sm text-slate-400">Tasks Completed</p>
                      <p className="text-2xl font-bold">{agent.taskCount || 0}</p>
                    </div>
                    <div>
                      <p className="text-sm text-slate-400">Success Rate</p>
                      <p className="text-2xl font-bold text-green-400">{agent.successRate || 100}%</p>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

// Video Studio Form Component
function VideoStudioForm() {
  const [formData, setFormData] = useState({
    script: '',
    provider: 'elevenlabs',
    quality: 'high'
  });
  const [file, setFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!file || !formData.script) return;

    setSubmitting(true);
    const data = new FormData();
    data.append('video', file);
    data.append('script', formData.script);
    data.append('voiceSettings', JSON.stringify({ provider: formData.provider }));
    data.append('outputSettings', JSON.stringify({ quality: formData.quality }));

    try {
      const response = await fetch(`${API_URL}/api/video/produce`, {
        method: 'POST',
        body: data
      });
      const result = await response.json();
      alert(`Job created: ${result.jobId}`);
    } catch (error) {
      alert('Failed to create job: ' + error.message);
    }
    setSubmitting(false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="block text-sm font-medium mb-2">Upload Video</label>
        <input
          type="file"
          accept="video/*"
          onChange={(e) => setFile(e.target.files[0])}
          className="w-full px-4 py-3 bg-slate-700 rounded-lg border border-slate-600 focus:border-blue-500 focus:outline-none"
        />
      </div>
      
      <div>
        <label className="block text-sm font-medium mb-2">Turkish Script</label>
        <textarea
          value={formData.script}
          onChange={(e) => setFormData({ ...formData, script: e.target.value })}
          placeholder="Enter the Turkish script for voiceover..."
          rows={4}
          className="w-full px-4 py-3 bg-slate-700 rounded-lg border border-slate-600 focus:border-blue-500 focus:outline-none resize-none"
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium mb-2">Voice Provider</label>
          <select
            value={formData.provider}
            onChange={(e) => setFormData({ ...formData, provider: e.target.value })}
            className="w-full px-4 py-3 bg-slate-700 rounded-lg border border-slate-600 focus:border-blue-500 focus:outline-none"
          >
            <option value="elevenlabs">ElevenLabs</option>
            <option value="azure">Azure TTS</option>
            <option value="google">Google TTS</option>
            <option value="openai">OpenAI TTS</option>
          </select>
        </div>
        
        <div>
          <label className="block text-sm font-medium mb-2">Quality</label>
          <select
            value={formData.quality}
            onChange={(e) => setFormData({ ...formData, quality: e.target.value })}
            className="w-full px-4 py-3 bg-slate-700 rounded-lg border border-slate-600 focus:border-blue-500 focus:outline-none"
          >
            <option value="low">Low (Fast)</option>
            <option value="medium">Medium</option>
            <option value="high">High (Slow)</option>
          </select>
        </div>
      </div>

      <button
        type="submit"
        disabled={submitting || !file || !formData.script}
        className="w-full py-3 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-600 disabled:cursor-not-allowed rounded-lg font-medium transition-colors flex items-center justify-center gap-2"
      >
        {submitting ? (
          <>
            <Loader className="w-5 h-5 animate-spin" />
            Processing...
          </>
        ) : (
          <>
            <Play className="w-5 h-5" />
            Create Video
          </>
        )}
      </button>
    </form>
  );
}

export default App;
