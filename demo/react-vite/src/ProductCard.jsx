import styles from './ProductCard.module.css';

export default function ProductCard({ product, onAdd }) {
  return (
    <article className={styles.card} data-testid={`product-${product.id}`}>
      <span className={styles.tag}>{product.tag}</span>
      <h2 className={styles.name}>{product.name}</h2>
      <p className={styles.unit}>{product.unit}</p>
      <div className={styles.row}>
        <span className={styles.price}>€{product.price.toFixed(2)}</span>
        <button type="button" className={styles.add} onClick={onAdd}>
          Add to cart
        </button>
      </div>
    </article>
  );
}
