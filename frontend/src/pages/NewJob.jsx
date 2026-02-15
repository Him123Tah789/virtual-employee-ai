import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, Video, Mic, Type, Settings2 } from 'lucide-react';
import { jobsAPI, brandsAPI } from '../api/client';
import toast from 'react-hot-toast';

export default function NewJob() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [brands, setBrands] = useState([]);
  const [step, setStep] = useState(1);
  
  const [formData, setFormData] = useState({
    brandId: '',
    script: '',
    product: {
      title: '',
      benefits: [''],
      price: '',
      ctaLink: ''
    },
    voiceSettings: {
      provider: 'openai',
      speed: 1.0,
      language: 'en-US'
    },
    subtitleSettings: {
      enabled: true,
      burnIn: true,
      fontSize: 24,
      position: 'bottom'
    },
    outputSettings: {
      formats: ['mp4'],
      aspectRatios: ['9:16'],
      quality: 'high'
    }
  });

  useEffect(() => {
    loadBrands();
  }, []);

  const loadBrands = async () => {
    try {
      const { data } = await brandsAPI.list({ limit: 100 });
      setBrands(data.brands || []);
    } catch (error) {
      console.error('Failed to load brands');
    }
  };

  const handleSubmit = async () => {
    setLoading(true);
    try {
      const inputManifest = {
        script: formData.script,
        product: {
          title: formData.product.title,
          benefits: formData.product.benefits.filter(b => b.trim()),
          price: formData.product.price,
          ctaLink: formData.product.ctaLink
        },
        voiceSettings: formData.voiceSettings,
        subtitleSettings: formData.subtitleSettings,
        outputSettings: formData.outputSettings
      };

      const payload = { inputManifest };
      if (formData.brandId) payload.brandId = formData.brandId;

      const { data } = await jobsAPI.create(payload);
      toast.success('Job created successfully!');
      navigate(`/jobs/${data.jobId}`);
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to create job');
    } finally {
      setLoading(false);
    }
  };

  const updateProduct = (field, value) => {
    setFormData(prev => ({
      ...prev,
      product: { ...prev.product, [field]: value }
    }));
  };

  const updateBenefit = (index, value) => {
    const benefits = [...formData.product.benefits];
    benefits[index] = value;
    updateProduct('benefits', benefits);
  };

  const addBenefit = () => {
    updateProduct('benefits', [...formData.product.benefits, '']);
  };

  const removeBenefit = (index) => {
    const benefits = formData.product.benefits.filter((_, i) => i !== index);
    updateProduct('benefits', benefits.length ? benefits : ['']);
  };

  return (
    <div className="max-w-3xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-4 mb-6">
        <button
          onClick={() => navigate('/jobs')}
          className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Create Video Job</h1>
          <p className="text-gray-500">Configure your video production settings</p>
        </div>
      </div>

      {/* Progress Steps */}
      <div className="flex items-center gap-2 mb-8">
        {[
          { num: 1, label: 'Content', icon: Type },
          { num: 2, label: 'Voice', icon: Mic },
          { num: 3, label: 'Output', icon: Settings2 }
        ].map(({ num, label, icon: Icon }) => (
          <button
            key={num}
            onClick={() => setStep(num)}
            className={`flex-1 flex items-center gap-2 p-3 rounded-lg border-2 transition-all
              ${step === num 
                ? 'border-indigo-600 bg-indigo-50 text-indigo-600' 
                : 'border-gray-200 hover:border-gray-300 text-gray-500'}`}
          >
            <Icon className="w-5 h-5" />
            <span className="font-medium">{label}</span>
          </button>
        ))}
      </div>

      <div className="bg-white rounded-xl shadow-sm p-6">
        {/* Step 1: Content */}
        {step === 1 && (
          <div className="space-y-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Brand (Optional)
              </label>
              <select
                value={formData.brandId}
                onChange={(e) => setFormData(prev => ({ ...prev, brandId: e.target.value }))}
                className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2
                         focus:ring-indigo-500 focus:border-indigo-500"
              >
                <option value="">Select a brand</option>
                {brands.map(brand => (
                  <option key={brand.id} value={brand.id}>{brand.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Product Title *
              </label>
              <input
                type="text"
                value={formData.product.title}
                onChange={(e) => updateProduct('title', e.target.value)}
                className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2
                         focus:ring-indigo-500 focus:border-indigo-500"
                placeholder="Amazing Product Name"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Script / Description *
              </label>
              <textarea
                value={formData.script}
                onChange={(e) => setFormData(prev => ({ ...prev, script: e.target.value }))}
                rows={4}
                className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2
                         focus:ring-indigo-500 focus:border-indigo-500"
                placeholder="Write your video script or product description..."
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Key Benefits
              </label>
              <div className="space-y-2">
                {formData.product.benefits.map((benefit, index) => (
                  <div key={index} className="flex gap-2">
                    <input
                      type="text"
                      value={benefit}
                      onChange={(e) => updateBenefit(index, e.target.value)}
                      className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2
                               focus:ring-indigo-500 focus:border-indigo-500"
                      placeholder={`Benefit ${index + 1}`}
                    />
                    {formData.product.benefits.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeBenefit(index)}
                        className="px-3 text-red-500 hover:bg-red-50 rounded-lg"
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={addBenefit}
                  className="text-sm text-indigo-600 hover:underline"
                >
                  + Add another benefit
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Price
                </label>
                <input
                  type="text"
                  value={formData.product.price}
                  onChange={(e) => updateProduct('price', e.target.value)}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2
                           focus:ring-indigo-500 focus:border-indigo-500"
                  placeholder="$99.99"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  CTA Link
                </label>
                <input
                  type="url"
                  value={formData.product.ctaLink}
                  onChange={(e) => updateProduct('ctaLink', e.target.value)}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2
                           focus:ring-indigo-500 focus:border-indigo-500"
                  placeholder="https://yourstore.com/product"
                />
              </div>
            </div>
          </div>
        )}

        {/* Step 2: Voice Settings */}
        {step === 2 && (
          <div className="space-y-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Voice Provider
              </label>
              <select
                value={formData.voiceSettings.provider}
                onChange={(e) => setFormData(prev => ({
                  ...prev,
                  voiceSettings: { ...prev.voiceSettings, provider: e.target.value }
                }))}
                className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2
                         focus:ring-indigo-500 focus:border-indigo-500"
              >
                <option value="openai">OpenAI TTS</option>
                <option value="elevenlabs">ElevenLabs</option>
                <option value="azure">Azure Speech</option>
                <option value="google">Google Cloud TTS</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Language
              </label>
              <select
                value={formData.voiceSettings.language}
                onChange={(e) => setFormData(prev => ({
                  ...prev,
                  voiceSettings: { ...prev.voiceSettings, language: e.target.value }
                }))}
                className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2
                         focus:ring-indigo-500 focus:border-indigo-500"
              >
                <option value="en-US">English (US)</option>
                <option value="en-GB">English (UK)</option>
                <option value="tr-TR">Turkish</option>
                <option value="es-ES">Spanish</option>
                <option value="fr-FR">French</option>
                <option value="de-DE">German</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Speech Speed: {formData.voiceSettings.speed}x
              </label>
              <input
                type="range"
                min="0.5"
                max="2"
                step="0.1"
                value={formData.voiceSettings.speed}
                onChange={(e) => setFormData(prev => ({
                  ...prev,
                  voiceSettings: { ...prev.voiceSettings, speed: parseFloat(e.target.value) }
                }))}
                className="w-full"
              />
            </div>

            <div className="border-t pt-6">
              <h3 className="font-medium text-gray-900 mb-4">Subtitle Settings</h3>
              
              <div className="space-y-4">
                <label className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={formData.subtitleSettings.enabled}
                    onChange={(e) => setFormData(prev => ({
                      ...prev,
                      subtitleSettings: { ...prev.subtitleSettings, enabled: e.target.checked }
                    }))}
                    className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                  />
                  <span className="text-sm text-gray-700">Enable subtitles</span>
                </label>

                {formData.subtitleSettings.enabled && (
                  <>
                    <label className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={formData.subtitleSettings.burnIn}
                        onChange={(e) => setFormData(prev => ({
                          ...prev,
                          subtitleSettings: { ...prev.subtitleSettings, burnIn: e.target.checked }
                        }))}
                        className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                      />
                      <span className="text-sm text-gray-700">Burn subtitles into video</span>
                    </label>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Position
                      </label>
                      <select
                        value={formData.subtitleSettings.position}
                        onChange={(e) => setFormData(prev => ({
                          ...prev,
                          subtitleSettings: { ...prev.subtitleSettings, position: e.target.value }
                        }))}
                        className="w-full px-4 py-2.5 border border-gray-300 rounded-lg"
                      >
                        <option value="top">Top</option>
                        <option value="center">Center</option>
                        <option value="bottom">Bottom</option>
                      </select>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Step 3: Output Settings */}
        {step === 3 && (
          <div className="space-y-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Output Formats
              </label>
              <div className="flex gap-3">
                {['mp4', 'webm', 'mov'].map(format => (
                  <label key={format} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={formData.outputSettings.formats.includes(format)}
                      onChange={(e) => {
                        const formats = e.target.checked
                          ? [...formData.outputSettings.formats, format]
                          : formData.outputSettings.formats.filter(f => f !== format);
                        setFormData(prev => ({
                          ...prev,
                          outputSettings: { ...prev.outputSettings, formats }
                        }));
                      }}
                      className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                    />
                    <span className="text-sm uppercase">{format}</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Aspect Ratios
              </label>
              <div className="flex gap-3">
                {['9:16', '1:1', '16:9'].map(ratio => (
                  <label key={ratio} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={formData.outputSettings.aspectRatios.includes(ratio)}
                      onChange={(e) => {
                        const aspectRatios = e.target.checked
                          ? [...formData.outputSettings.aspectRatios, ratio]
                          : formData.outputSettings.aspectRatios.filter(r => r !== ratio);
                        setFormData(prev => ({
                          ...prev,
                          outputSettings: { ...prev.outputSettings, aspectRatios }
                        }));
                      }}
                      className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                    />
                    <span className="text-sm">
                      {ratio === '9:16' ? 'Vertical (9:16)' : ratio === '1:1' ? 'Square (1:1)' : 'Horizontal (16:9)'}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Quality
              </label>
              <select
                value={formData.outputSettings.quality}
                onChange={(e) => setFormData(prev => ({
                  ...prev,
                  outputSettings: { ...prev.outputSettings, quality: e.target.value }
                }))}
                className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2
                         focus:ring-indigo-500 focus:border-indigo-500"
              >
                <option value="low">Low (480p)</option>
                <option value="medium">Medium (720p)</option>
                <option value="high">High (1080p)</option>
              </select>
            </div>
          </div>
        )}

        {/* Navigation */}
        <div className="flex items-center justify-between mt-8 pt-6 border-t">
          <button
            onClick={() => setStep(s => Math.max(1, s - 1))}
            disabled={step === 1}
            className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors
                     disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Previous
          </button>
          
          {step < 3 ? (
            <button
              onClick={() => setStep(s => s + 1)}
              className="px-6 py-2 bg-indigo-600 text-white rounded-lg font-medium
                       hover:bg-indigo-700 transition-colors"
            >
              Next
            </button>
          ) : (
            <button
              onClick={handleSubmit}
              disabled={loading || !formData.product.title || !formData.script}
              className="flex items-center gap-2 px-6 py-2 bg-indigo-600 text-white rounded-lg 
                       font-medium hover:bg-indigo-700 transition-colors
                       disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Creating...
                </>
              ) : (
                <>
                  <Video className="w-5 h-5" />
                  Create Job
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
