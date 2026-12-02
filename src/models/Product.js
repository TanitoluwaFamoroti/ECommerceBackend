// server/src/models/Product.js
import mongoose from 'mongoose';

const { Schema } = mongoose;

const variantSchema = new Schema(
  {
    sku: { type: String, trim: true },
    // e.g. { size: 'M', color: 'Blue' }
    options: { type: Map, of: String },
    // Optional override; falls back to the product price when omitted. Integer cents.
    price: { type: Number, min: 0, validate: Number.isInteger },
    stock: { type: Number, min: 0, default: 0, validate: Number.isInteger },
  },
  { _id: true }
);

const productSchema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'Product name is required'],
      trim: true,
      maxlength: 200,
    },
    slug: {
      type: String,
      required: true,
      unique: true, // creates the unique index the service relies on
      lowercase: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 5000,
      default: '',
    },
    // Stored as integer cents to avoid floating-point errors ($19.99 -> 1999)
    price: {
      type: Number,
      required: [true, 'Price is required'],
      min: [0, 'Price cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'Price must be an integer number of cents',
      },
    },
    images: [
      {
        url: { type: String, required: true },
        alt: { type: String, default: '' },
      },
    ],
    category: {
      type: String,
      trim: true,
      index: true,
    },
    // Used when the product has no variants
    stock: {
      type: Number,
      default: 0,
      min: [0, 'Stock cannot be negative'], // last line of defense against overselling
      validate: {
        validator: Number.isInteger,
        message: 'Stock must be a whole number',
      },
    },
    variants: [variantSchema],
  },
  {
    timestamps: true, // createdAt, updatedAt
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Text search used by listProducts({ search })
productSchema.index({ name: 'text', description: 'text' });

// Common listing queries: filter by category, sort by price or date
productSchema.index({ category: 1, price: 1 });
productSchema.index({ createdAt: -1 });

// Computed, not stored
productSchema.virtual('priceFormatted').get(function priceFormatted() {
  return `$${(this.price / 100).toFixed(2)}`;
});

productSchema.virtual('inStock').get(function inStock() {
  return this.stock > 0;
});

// Instance method: single-entity rule that belongs on the model
productSchema.methods.hasStock = function hasStock(quantity = 1) {
  return this.stock >= quantity;
};

const Product = mongoose.models.Product || mongoose.model('Product', productSchema);

export default Product;