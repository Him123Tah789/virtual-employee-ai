import { useState } from 'react';
import { Bot, Search, BarChart3, FileText, ShoppingBag, Loader2 } from 'lucide-react';
import { agentsAPI } from '../api/client';
import toast from 'react-hot-toast';

const agents = [
  {
    id: 'product-research',
    name: 'Product Research',
    description: 'Find winning products with AI-powered market analysis',
    icon: Search,
    color: 'bg-blue-500'
  },
  {
    id: 'competitor-analysis',
    name: 'Competitor Analysis',
    description: 'Analyze competitor strategies and market positioning',
    icon: BarChart3,
    color: 'bg-purple-500'
  },
  {
    id: 'ad-brief',
    name: 'Ad Brief Generator',
    description: 'Generate creative briefs for advertising campaigns',
    icon: FileText,
    color: 'bg-green-500'
  },
  {
    id: 'shopify-structure',
    name: 'Shopify Structure',
    description: 'Generate optimal Shopify store structure and pages',
    icon: ShoppingBag,
    color: 'bg-orange-500'
  }
];

export default function Agents() {
  const [selectedAgent, setSelectedAgent] = useState(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [input, setInput] = useState('');

  const runAgent = async () => {
    if (!selectedAgent || !input) return;
    
    setLoading(true);
    setResult(null);
    
    try {
      let response;
      switch (selectedAgent) {
        case 'product-research':
          response = await agentsAPI.productResearch({ query: input });
          break;
        case 'competitor-analysis':
          response = await agentsAPI.competitorAnalysis({ competitorUrl: input });
          break;
        case 'ad-brief':
          response = await agentsAPI.adBrief({ productDescription: input });
          break;
        case 'shopify-structure':
          response = await agentsAPI.shopifyStructure({ sourceUrl: input });
          break;
      }
      setResult(response.data);
      toast.success('Analysis complete!');
    } catch (error) {
      toast.error(error.response?.data?.error || 'Agent failed');
    } finally {
      setLoading(false);
    }
  };

  const getPlaceholder = () => {
    switch (selectedAgent) {
      case 'product-research':
        return 'Enter product category or niche (e.g., "wireless earbuds", "pet accessories")';
      case 'competitor-analysis':
        return 'Enter competitor website URL';
      case 'ad-brief':
        return 'Describe your product or service';
      case 'shopify-structure':
        return 'Enter reference store URL or describe your store concept';
      default:
        return 'Select an agent to get started';
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">AI Agents</h1>
        <p className="text-gray-500 mt-1">Use AI-powered tools for research and content generation</p>
      </div>

      {/* Agent Selection */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {agents.map((agent) => (
          <button
            key={agent.id}
            onClick={() => { setSelectedAgent(agent.id); setResult(null); }}
            className={`p-4 rounded-xl text-left transition-all ${
              selectedAgent === agent.id
                ? 'bg-white ring-2 ring-indigo-600 shadow-md'
                : 'bg-white shadow-sm hover:shadow-md'
            }`}
          >
            <div className={`w-10 h-10 ${agent.color} rounded-lg flex items-center justify-center mb-3`}>
              <agent.icon className="w-5 h-5 text-white" />
            </div>
            <h3 className="font-semibold text-gray-900">{agent.name}</h3>
            <p className="text-sm text-gray-500 mt-1">{agent.description}</p>
          </button>
        ))}
      </div>

      {/* Input Section */}
      {selectedAgent && (
        <div className="bg-white rounded-xl shadow-sm p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            {agents.find(a => a.id === selectedAgent)?.name}
          </h2>
          
          <div className="space-y-4">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={getPlaceholder()}
              rows={3}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2
                       focus:ring-indigo-500 focus:border-indigo-500"
            />
            
            <button
              onClick={runAgent}
              disabled={loading || !input}
              className="flex items-center gap-2 px-6 py-2.5 bg-indigo-600 text-white rounded-lg
                       font-medium hover:bg-indigo-700 transition-colors
                       disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Analyzing...
                </>
              ) : (
                <>
                  <Bot className="w-5 h-5" />
                  Run Agent
                </>
              )}
            </button>
          </div>

          {/* Results */}
          {result && (
            <div className="mt-6 p-4 bg-gray-50 rounded-lg">
              <h3 className="font-medium text-gray-900 mb-2">Results</h3>
              <pre className="text-sm text-gray-600 whitespace-pre-wrap overflow-auto max-h-96">
                {JSON.stringify(result, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}

      {!selectedAgent && (
        <div className="bg-white rounded-xl shadow-sm p-12 text-center">
          <Bot className="w-12 h-12 mx-auto mb-4 text-gray-300" />
          <p className="text-gray-500">Select an AI agent to get started</p>
        </div>
      )}
    </div>
  );
}
