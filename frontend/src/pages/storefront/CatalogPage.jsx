import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SlidersHorizontal, X } from 'lucide-react';
import { api } from '../../services/apiClient.js';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { useCart } from '../../contexts/CartContext.jsx';
import { useToast } from '../../contexts/ToastContext.jsx';
import {
  Button,
  Drawer,
  EmptyState,
  ErrorState,
  Input,
  Pagination,
  ProductCard,
  ProductGridSkeleton,
  Select,
} from '../../components/ui/UIKit.jsx';

export function CatalogPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { isAuthenticated, isCustomer } = useAuth();
  const { wishlistIds, toggleWishlist } = useCart();
  const toast = useToast();

  const [facets, setFacets] = useState({ categories: [], brands: [], colors: [], sizes: [] });
  const [products, setProducts] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  const filters = {
    search: searchParams.get('search') || '',
    category: searchParams.get('category') || '',
    brand: searchParams.get('brand') || '',
    gender: searchParams.get('gender') || '',
    colorId: searchParams.get('colorId') || '',
    sizeId: searchParams.get('sizeId') || '',
    minPrice: searchParams.get('minPrice') || '',
    maxPrice: searchParams.get('maxPrice') || '',
    sort: searchParams.get('sort') || 'newest',
    page: Number(searchParams.get('page') || 1),
  };

  const [draftSearch, setDraftSearch] = useState(filters.search);
  const [draftMinPrice, setDraftMinPrice] = useState(filters.minPrice);
  const [draftMaxPrice, setDraftMaxPrice] = useState(filters.maxPrice);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    setDraftSearch(filters.search);
  }, [filters.search]);
  useEffect(() => {
    setDraftMinPrice(filters.minPrice);
  }, [filters.minPrice]);
  useEffect(() => {
    setDraftMaxPrice(filters.maxPrice);
  }, [filters.maxPrice]);

  useEffect(() => {
    if (
      draftSearch === filters.search &&
      draftMinPrice === filters.minPrice &&
      draftMaxPrice === filters.maxPrice
    ) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams(searchParams);
      if (draftSearch.trim()) next.set('search', draftSearch.trim());
      else next.delete('search');
      if (draftMinPrice) next.set('minPrice', draftMinPrice);
      else next.delete('minPrice');
      if (draftMaxPrice) next.set('maxPrice', draftMaxPrice);
      else next.delete('maxPrice');
      next.delete('page');
      setSearchParams(next, { replace: true });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [
    draftSearch,
    draftMinPrice,
    draftMaxPrice,
    filters.search,
    filters.minPrice,
    filters.maxPrice,
    searchParams,
    setSearchParams,
  ]);

  useEffect(() => {
    Promise.all([api.get('/categories'), api.get('/brands'), api.get('/colors'), api.get('/sizes')])
      .then(([c, b, co, s]) => {
        setFacets({
          categories: c?.data || [],
          brands: b?.data || [],
          colors: co?.data || [],
          sizes: s?.data || [],
        });
      })
      .catch(() => {});
  }, []);

  const loadProducts = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/products', {
        query: {
          search: filters.search,
          category: filters.category,
          brand: filters.brand,
          gender: filters.gender,
          colorId: filters.colorId,
          sizeId: filters.sizeId,
          minPrice: filters.minPrice,
          maxPrice: filters.maxPrice,
          sort: filters.sort,
          page: filters.page,
          limit: 12,
        },
      });
      if (seq !== loadSeqRef.current) return;
      setProducts(res?.data || []);
      setPagination(res?.pagination || null);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err.message || 'Không thể tải danh sách sản phẩm.');
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [
    filters.search,
    filters.category,
    filters.brand,
    filters.gender,
    filters.colorId,
    filters.sizeId,
    filters.minPrice,
    filters.maxPrice,
    filters.sort,
    filters.page,
  ]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const updateFilter = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setSearchParams(next);
  };

  const resetFilters = () => {
    setDraftSearch('');
    setDraftMinPrice('');
    setDraftMaxPrice('');
    setSearchParams({});
  };

  const handleWishlist = async (productId) => {
    if (!isAuthenticated || !isCustomer) {
      toast.info('Vui lòng đăng nhập bằng tài khoản khách hàng để lưu sản phẩm yêu thích.');
      return;
    }
    try {
      const added = await toggleWishlist(productId);
      toast.success(added ? 'Đã thêm vào yêu thích.' : 'Đã xóa khỏi yêu thích.');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const filterForm = (
    <div className="space-y-5">
      <Input
        label="Từ khóa"
        placeholder="Tên áo, thương hiệu..."
        value={draftSearch}
        onChange={(e) => setDraftSearch(e.target.value)}
      />

      <Select
        label="Giới tính"
        value={filters.gender}
        onChange={(e) => updateFilter('gender', e.target.value)}
      >
        <option value="">Tất cả giới tính</option>
        <option value="WOMEN">Nữ</option>
        <option value="MEN">Nam</option>
        <option value="UNISEX">Unisex</option>
        <option value="UNKNOWN">Chưa xác định</option>
      </Select>

      <Select
        label="Danh mục"
        value={filters.category}
        onChange={(e) => updateFilter('category', e.target.value)}
      >
        <option value="">Tất cả danh mục</option>
        {facets.categories.map((c) => (
          <option key={c.categoryId} value={c.slug}>
            {c.name}
          </option>
        ))}
      </Select>

      <Select
        label="Thương hiệu"
        value={filters.brand}
        onChange={(e) => updateFilter('brand', e.target.value)}
      >
        <option value="">Tất cả thương hiệu</option>
        {facets.brands.map((b) => (
          <option key={b.brandId} value={b.slug}>
            {b.name}
          </option>
        ))}
      </Select>

      <Select
        label="Màu sắc"
        value={filters.colorId}
        onChange={(e) => updateFilter('colorId', e.target.value)}
      >
        <option value="">Tất cả màu sắc</option>
        {facets.colors.map((c) => (
          <option key={c.colorId} value={c.colorId}>
            {c.name}
          </option>
        ))}
      </Select>

      <Select
        label="Kích cỡ"
        value={filters.sizeId}
        onChange={(e) => updateFilter('sizeId', e.target.value)}
      >
        <option value="">Tất cả kích cỡ</option>
        {facets.sizes.map((s) => (
          <option key={s.sizeId} value={s.sizeId}>
            {s.sizeCode}
          </option>
        ))}
      </Select>

      <div className="grid grid-cols-2 gap-2.5">
        <Input
          label="Giá từ (₫)"
          type="number"
          min="0"
          step="100000"
          placeholder="0"
          value={draftMinPrice}
          onChange={(e) => setDraftMinPrice(e.target.value)}
        />
        <Input
          label="Đến (₫)"
          type="number"
          min="0"
          step="100000"
          placeholder="5000000"
          value={draftMaxPrice}
          onChange={(e) => setDraftMaxPrice(e.target.value)}
        />
      </div>

      <Button variant="secondary" size="sm" className="w-full" onClick={resetFilters}>
        Xóa toàn bộ bộ lọc
      </Button>
    </div>
  );

  const activeChips = [];
  if (filters.search) activeChips.push({ key: 'search', label: `Từ khóa: ${filters.search}` });
  if (filters.gender) {
    const gMap = { WOMEN: 'Nữ', MEN: 'Nam', UNISEX: 'Unisex', UNKNOWN: 'Chưa xác định' };
    activeChips.push({
      key: 'gender',
      label: `Giới tính: ${gMap[filters.gender] || filters.gender}`,
    });
  }
  if (filters.category) {
    const c = facets.categories.find((x) => x.slug === filters.category);
    activeChips.push({ key: 'category', label: `Danh mục: ${c?.name || filters.category}` });
  }
  if (filters.brand) {
    const b = facets.brands.find((x) => x.slug === filters.brand);
    activeChips.push({ key: 'brand', label: `Thương hiệu: ${b?.name || filters.brand}` });
  }
  if (filters.colorId) {
    const co = facets.colors.find((x) => String(x.colorId) === String(filters.colorId));
    activeChips.push({ key: 'colorId', label: `Màu: ${co?.name || filters.colorId}` });
  }
  if (filters.sizeId) {
    const s = facets.sizes.find((x) => String(x.sizeId) === String(filters.sizeId));
    activeChips.push({ key: 'sizeId', label: `Size: ${s?.sizeCode || filters.sizeId}` });
  }
  if (filters.minPrice)
    activeChips.push({
      key: 'minPrice',
      label: `Từ ${Number(filters.minPrice).toLocaleString('vi-VN')} ₫`,
    });
  if (filters.maxPrice)
    activeChips.push({
      key: 'maxPrice',
      label: `Đến ${Number(filters.maxPrice).toLocaleString('vi-VN')} ₫`,
    });

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <div className="flex flex-col justify-between gap-4 border-b border-border pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-medium tracking-[0.22em] text-bronze-text uppercase">
            LUCID Boutique
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-ink sm:text-4xl">
            Bộ sưu tập thời trang
          </h1>
          {pagination && (
            <p className="mt-1 text-xs text-muted-strong tabular-nums">
              Hiển thị {pagination.total} thiết kế phù hợp
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 items-center gap-2.5 sm:flex sm:gap-3">
          <Button
            variant="secondary"
            size="sm"
            className="w-full lg:hidden"
            onClick={() => setMobileFilterOpen(true)}
          >
            <SlidersHorizontal className="h-4 w-4" />
            Bộ lọc{activeChips.length > 0 ? ` (${activeChips.length})` : ''}
          </Button>
          <div className="w-full sm:w-48">
            <Select
              aria-label="Sắp xếp sản phẩm"
              value={filters.sort}
              onChange={(e) => updateFilter('sort', e.target.value)}
            >
              <option value="newest">Mới nhất</option>
              <option value="price_asc">Giá: Thấp đến cao</option>
              <option value="price_desc">Giá: Cao đến thấp</option>
              <option value="name_asc">Tên A → Z</option>
            </Select>
          </div>
        </div>
      </div>

      {activeChips.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => {
                if (chip.key === 'search') setDraftSearch('');
                if (chip.key === 'minPrice') setDraftMinPrice('');
                if (chip.key === 'maxPrice') setDraftMaxPrice('');
                updateFilter(chip.key, '');
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 border border-bronze/45 bg-cream/70 px-2.5 py-1 text-xs text-ink transition-colors hover:border-ink hover:bg-canvas"
            >
              <span>{chip.label}</span>
              <X className="h-3 w-3 text-muted-strong" aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            onClick={resetFilters}
            className="cursor-pointer px-2 py-1 text-xs font-medium text-bronze-text underline-offset-2 hover:underline"
          >
            Xóa tất cả
          </button>
        </div>
      )}

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:col-span-3 lg:block">
          <div className="lux-editorial-shadow sticky top-24 border border-border bg-canvas p-5">
            {filterForm}
          </div>
        </aside>

        {/* Product Grid */}
        <div className="lg:col-span-9">
          {loading ? (
            <ProductGridSkeleton count={8} />
          ) : error ? (
            <ErrorState message={error} onRetry={loadProducts} />
          ) : products.length === 0 ? (
            <EmptyState
              title="Không tìm thấy thiết kế phù hợp"
              description="Thử thay đổi bộ lọc danh mục, màu sắc, kích cỡ hoặc khoảng giá để khám phá thêm."
              action={
                <Button variant="secondary" onClick={resetFilters}>
                  Đặt lại bộ lọc
                </Button>
              }
            />
          ) : (
            <>
              <div
                key={`${filters.page}-${filters.sort}-${filters.category}-${filters.brand}-${filters.gender}`}
                className="lux-stagger grid grid-cols-2 gap-3.5 sm:grid-cols-3 sm:gap-6"
              >
                {products.map((product) => (
                  <ProductCard
                    key={product.productId}
                    product={product}
                    isWishlisted={wishlistIds.has(String(product.productId))}
                    onToggleWishlist={handleWishlist}
                  />
                ))}
              </div>
              <Pagination
                pagination={pagination}
                onPageChange={(p) => updateFilter('page', String(p))}
              />
            </>
          )}
        </div>
      </div>

      {/* Mobile Filter Drawer */}
      <Drawer
        open={mobileFilterOpen}
        onClose={() => setMobileFilterOpen(false)}
        title="Bộ lọc sản phẩm"
        side="right"
        className="lg:hidden"
      >
        <div className="p-6">{filterForm}</div>
      </Drawer>
    </div>
  );
}
