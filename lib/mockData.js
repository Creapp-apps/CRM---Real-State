// Helpers de catálogo: formato, filtros y orden. Las propiedades salen solo de MercadoLibre.

/**
 * Helper to format price
 */
export function formatPrice(price, currency = 'USD', label = '') {
  const formatted = new Intl.NumberFormat('es-AR', {
    style: 'decimal',
    maximumFractionDigits: 0,
  }).format(price);
  return `${currency} ${formatted}${label || ''}`;
}

/**
 * Filter properties
 */
export function filterProperties(props, filters = {}) {
  return props.filter(p => {
    // "temporario" es un subconjunto de alquiler: operationType solo vale venta | alquiler.
    if (filters.operation === 'temporario') {
      if (p.operation !== 'Alquiler temporario') return false;
    } else if (filters.operation && p.operationType !== filters.operation) return false;
    if (filters.type && p.type !== filters.type) return false;
    if (filters.neighborhood && p.neighborhood !== filters.neighborhood) return false;
    if (filters.currency && p.currency && p.currency.toUpperCase() !== filters.currency.toUpperCase()) return false;
    if (filters.minPrice && p.price < filters.minPrice) return false;
    if (filters.maxPrice && p.price > filters.maxPrice) return false;
    if (filters.bedrooms && p.bedrooms < parseInt(filters.bedrooms)) return false;
    if (filters.search) {
      const q = filters.search.toLowerCase();
      return (
        p.title.toLowerCase().includes(q) ||
        p.location.toLowerCase().includes(q) ||
        p.neighborhood.toLowerCase().includes(q) ||
        p.type.toLowerCase().includes(q)
      );
    }
    return true;
  });
}

/**
 * Sort properties
 */
export function sortProperties(props, sortBy = 'recent') {
  const sorted = [...props];
  switch (sortBy) {
    case 'price-asc':
      return sorted.sort((a, b) => a.price - b.price);
    case 'price-desc':
      return sorted.sort((a, b) => b.price - a.price);
    case 'area':
      return sorted.sort((a, b) => b.totalArea - a.totalArea);
    case 'recent':
    default:
      return sorted.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }
}
