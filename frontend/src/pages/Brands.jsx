import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { 
  Palette, 
  Plus, 
  Edit2, 
  Trash2, 
  Loader2,
  MoreVertical
} from 'lucide-react';
import { brandsAPI } from '../api/client';
import toast from 'react-hot-toast';

export default function Brands() {
  const [brands, setBrands] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingBrand, setEditingBrand] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    slug: '',
    tone: 'professional',
    colors: { primary: '#6366f1', secondary: '#ffffff' }
  });

  useEffect(() => {
    loadBrands();
  }, []);

  const loadBrands = async () => {
    try {
      const { data } = await brandsAPI.list({ limit: 100 });
      setBrands(data.brands || []);
    } catch (error) {
      toast.error('Failed to load brands');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      if (editingBrand) {
        await brandsAPI.update(editingBrand.id, formData);
        toast.success('Brand updated');
      } else {
        await brandsAPI.create(formData);
        toast.success('Brand created');
      }
      setShowModal(false);
      setEditingBrand(null);
      resetForm();
      loadBrands();
    } catch (error) {
      console.error('Brand operation failed:', error.response?.data || error);
      const errorMsg = error.response?.data?.error || error.response?.data?.details?.[0]?.message || 'Operation failed';
      toast.error(errorMsg);
    }
  };

  const handleEdit = (brand) => {
    setEditingBrand(brand);
    setFormData({
      name: brand.name,
      slug: brand.slug,
      tone: brand.tone || 'professional',
      colors: brand.colors || { primary: '#6366f1', secondary: '#ffffff' }
    });
    setShowModal(true);
  };

  const handleDelete = async (brandId) => {
    if (!confirm('Are you sure you want to delete this brand?')) return;
    try {
      await brandsAPI.delete(brandId);
      toast.success('Brand deleted');
      loadBrands();
    } catch (error) {
      toast.error('Failed to delete brand');
    }
  };

  const resetForm = () => {
    setFormData({
      name: '',
      slug: '',
      tone: 'professional',
      colors: { primary: '#6366f1', secondary: '#ffffff' }
    });
  };

  const generateSlug = (name) => {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Brands</h1>
          <p className="text-gray-500 mt-1">Manage your brand configurations</p>
        </div>
        <button
          onClick={() => { resetForm(); setEditingBrand(null); setShowModal(true); }}
          className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg
                   hover:bg-indigo-700 transition-colors font-medium"
        >
          <Plus className="w-5 h-5" />
          Add Brand
        </button>
      </div>

      {/* Brands Grid */}
      {brands.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm p-12 text-center">
          <Palette className="w-12 h-12 mx-auto mb-4 text-gray-300" />
          <p className="text-gray-500 mb-4">No brands yet</p>
          <button
            onClick={() => setShowModal(true)}
            className="text-indigo-600 hover:underline"
          >
            Create your first brand
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {brands.map((brand) => (
            <div
              key={brand.id}
              className="bg-white rounded-xl shadow-sm p-6 hover:shadow-md transition-shadow"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div
                    className="w-12 h-12 rounded-lg flex items-center justify-center"
                    style={{ backgroundColor: brand.colors?.primary || '#6366f1' }}
                  >
                    <span className="text-white font-bold text-lg">
                      {brand.name[0].toUpperCase()}
                    </span>
                  </div>
                  <div>
                    <h3 className="font-semibold text-gray-900">{brand.name}</h3>
                    <p className="text-sm text-gray-500">/{brand.slug}</p>
                  </div>
                </div>
                <div className="flex gap-1">
                  <button
                    onClick={() => handleEdit(brand)}
                    className="p-2 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleDelete(brand.id)}
                    className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-2">
                <span className="px-2 py-1 text-xs bg-gray-100 text-gray-600 rounded">
                  {brand.tone || 'professional'}
                </span>
                <div className="flex gap-1">
                  <div
                    className="w-5 h-5 rounded border"
                    style={{ backgroundColor: brand.colors?.primary || '#6366f1' }}
                    title="Primary color"
                  />
                  <div
                    className="w-5 h-5 rounded border"
                    style={{ backgroundColor: brand.colors?.secondary || '#ffffff' }}
                    title="Secondary color"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6">
            <h2 className="text-xl font-bold text-gray-900 mb-4">
              {editingBrand ? 'Edit Brand' : 'Add Brand'}
            </h2>
            
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Brand Name
                </label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => {
                    setFormData(prev => ({
                      ...prev,
                      name: e.target.value,
                      slug: editingBrand ? prev.slug : generateSlug(e.target.value)
                    }));
                  }}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2
                           focus:ring-indigo-500 focus:border-indigo-500"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Slug
                </label>
                <input
                  type="text"
                  value={formData.slug}
                  onChange={(e) => setFormData(prev => ({ ...prev, slug: e.target.value }))}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2
                           focus:ring-indigo-500 focus:border-indigo-500"
                  pattern="[a-z0-9-]+"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Brand Tone
                </label>
                <select
                  value={formData.tone}
                  onChange={(e) => setFormData(prev => ({ ...prev, tone: e.target.value }))}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2
                           focus:ring-indigo-500 focus:border-indigo-500"
                >
                  <option value="professional">Professional</option>
                  <option value="casual">Casual</option>
                  <option value="friendly">Friendly</option>
                  <option value="luxurious">Luxurious</option>
                  <option value="playful">Playful</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Primary Color
                  </label>
                  <input
                    type="color"
                    value={formData.colors.primary}
                    onChange={(e) => setFormData(prev => ({
                      ...prev,
                      colors: { ...prev.colors, primary: e.target.value }
                    }))}
                    className="w-full h-10 rounded-lg cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Secondary Color
                  </label>
                  <input
                    type="color"
                    value={formData.colors.secondary}
                    onChange={(e) => setFormData(prev => ({
                      ...prev,
                      colors: { ...prev.colors, secondary: e.target.value }
                    }))}
                    className="w-full h-10 rounded-lg cursor-pointer"
                  />
                </div>
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => { setShowModal(false); setEditingBrand(null); }}
                  className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg
                           hover:bg-gray-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 px-4 py-2 bg-indigo-600 text-white rounded-lg
                           hover:bg-indigo-700 transition-colors"
                >
                  {editingBrand ? 'Update' : 'Create'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
