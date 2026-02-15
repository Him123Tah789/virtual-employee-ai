/**
 * Object Storage Service
 * Abstraction layer for S3/GCS with presigned URLs
 */

const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { Storage } = require('@google-cloud/storage');
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');
const logger = require('../lib/logger');

class StorageService {
  constructor() {
    this.provider = process.env.STORAGE_PROVIDER || 's3'; // 's3' or 'gcs'
    this.bucket = process.env.STORAGE_BUCKET;
    
    if (this.provider === 's3') {
      this.client = new S3Client({
        region: process.env.AWS_REGION || 'us-east-1',
        credentials: process.env.AWS_ACCESS_KEY_ID ? {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
        } : undefined
      });
    } else if (this.provider === 'gcs') {
      this.gcs = new Storage({
        keyFilename: process.env.GOOGLE_APPLICATION_CREDENTIALS
      });
      this.gcsBucket = this.gcs.bucket(this.bucket);
    }
    
    // Folder structure
    this.folders = {
      raw: 'raw',
      work: 'work',
      outputs: 'outputs',
      manifests: 'manifests',
      thumbnails: 'thumbnails'
    };
  }
  
  /**
   * Generate storage key with folder prefix
   */
  generateKey(folder, filename, jobId = null) {
    const folderPath = this.folders[folder] || folder;
    const timestamp = Date.now();
    const unique = uuidv4().split('-')[0];
    const safeName = filename.replace(/[^a-zA-Z0-9.-]/g, '_');
    
    if (jobId) {
      return `${folderPath}/${jobId}/${timestamp}-${unique}-${safeName}`;
    }
    return `${folderPath}/${timestamp}-${unique}-${safeName}`;
  }
  
  /**
   * Get presigned upload URL
   */
  async getUploadUrl(key, contentType, expiresIn = 3600) {
    if (this.provider === 's3') {
      const command = new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: contentType
      });
      
      const url = await getSignedUrl(this.client, command, { expiresIn });
      return { url, key, bucket: this.bucket };
    } else {
      const file = this.gcsBucket.file(key);
      const [url] = await file.getSignedUrl({
        version: 'v4',
        action: 'write',
        expires: Date.now() + expiresIn * 1000,
        contentType
      });
      return { url, key, bucket: this.bucket };
    }
  }
  
  /**
   * Get presigned download URL
   */
  async getDownloadUrl(key, expiresIn = 3600) {
    if (this.provider === 's3') {
      const command = new GetObjectCommand({
        Bucket: this.bucket,
        Key: key
      });
      
      const url = await getSignedUrl(this.client, command, { expiresIn });
      return url;
    } else {
      const file = this.gcsBucket.file(key);
      const [url] = await file.getSignedUrl({
        version: 'v4',
        action: 'read',
        expires: Date.now() + expiresIn * 1000
      });
      return url;
    }
  }
  
  /**
   * Upload buffer to storage
   */
  async upload(key, buffer, contentType, metadata = {}) {
    const checksum = crypto.createHash('md5').update(buffer).digest('hex');
    
    if (this.provider === 's3') {
      const command = new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: buffer,
        ContentType: contentType,
        Metadata: {
          ...metadata,
          checksum
        }
      });
      
      await this.client.send(command);
    } else {
      const file = this.gcsBucket.file(key);
      await file.save(buffer, {
        contentType,
        metadata: { ...metadata, checksum }
      });
    }
    
    logger.debug('File uploaded', { key, size: buffer.length, checksum });
    
    return {
      bucket: this.bucket,
      key,
      size: buffer.length,
      checksum,
      url: this.getPublicUrl(key)
    };
  }
  
  /**
   * Upload from stream
   */
  async uploadStream(key, stream, contentType, metadata = {}) {
    if (this.provider === 's3') {
      const chunks = [];
      for await (const chunk of stream) {
        chunks.push(chunk);
      }
      const buffer = Buffer.concat(chunks);
      return this.upload(key, buffer, contentType, metadata);
    } else {
      const file = this.gcsBucket.file(key);
      return new Promise((resolve, reject) => {
        const writeStream = file.createWriteStream({
          contentType,
          metadata
        });
        
        stream.pipe(writeStream)
          .on('finish', () => {
            resolve({
              bucket: this.bucket,
              key,
              url: this.getPublicUrl(key)
            });
          })
          .on('error', reject);
      });
    }
  }
  
  /**
   * Download file as buffer
   */
  async download(key) {
    if (this.provider === 's3') {
      const command = new GetObjectCommand({
        Bucket: this.bucket,
        Key: key
      });
      
      const response = await this.client.send(command);
      const chunks = [];
      for await (const chunk of response.Body) {
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    } else {
      const file = this.gcsBucket.file(key);
      const [buffer] = await file.download();
      return buffer;
    }
  }
  
  /**
   * Delete file
   */
  async delete(key) {
    if (this.provider === 's3') {
      const command = new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key
      });
      await this.client.send(command);
    } else {
      const file = this.gcsBucket.file(key);
      await file.delete();
    }
    
    logger.debug('File deleted', { key });
  }
  
  /**
   * Check if file exists and get metadata
   */
  async getMetadata(key) {
    try {
      if (this.provider === 's3') {
        const command = new HeadObjectCommand({
          Bucket: this.bucket,
          Key: key
        });
        const response = await this.client.send(command);
        return {
          exists: true,
          size: response.ContentLength,
          contentType: response.ContentType,
          lastModified: response.LastModified,
          metadata: response.Metadata
        };
      } else {
        const file = this.gcsBucket.file(key);
        const [metadata] = await file.getMetadata();
        return {
          exists: true,
          size: parseInt(metadata.size),
          contentType: metadata.contentType,
          lastModified: metadata.updated,
          metadata: metadata.metadata
        };
      }
    } catch (error) {
      if (error.name === 'NotFound' || error.code === 404) {
        return { exists: false };
      }
      throw error;
    }
  }
  
  /**
   * Get public URL (if bucket is public or using CDN)
   */
  getPublicUrl(key) {
    const cdnUrl = process.env.CDN_URL;
    if (cdnUrl) {
      return `${cdnUrl}/${key}`;
    }
    
    if (this.provider === 's3') {
      return `https://${this.bucket}.s3.${process.env.AWS_REGION || 'us-east-1'}.amazonaws.com/${key}`;
    } else {
      return `https://storage.googleapis.com/${this.bucket}/${key}`;
    }
  }
  
  /**
   * Copy file within storage
   */
  async copy(sourceKey, destKey) {
    if (this.provider === 's3') {
      const { CopyObjectCommand } = require('@aws-sdk/client-s3');
      const command = new CopyObjectCommand({
        Bucket: this.bucket,
        CopySource: `${this.bucket}/${sourceKey}`,
        Key: destKey
      });
      await this.client.send(command);
    } else {
      const sourceFile = this.gcsBucket.file(sourceKey);
      const destFile = this.gcsBucket.file(destKey);
      await sourceFile.copy(destFile);
    }
    
    return { bucket: this.bucket, key: destKey };
  }
  
  /**
   * List files with prefix
   */
  async list(prefix, maxResults = 100) {
    if (this.provider === 's3') {
      const { ListObjectsV2Command } = require('@aws-sdk/client-s3');
      const command = new ListObjectsV2Command({
        Bucket: this.bucket,
        Prefix: prefix,
        MaxKeys: maxResults
      });
      
      const response = await this.client.send(command);
      return (response.Contents || []).map(obj => ({
        key: obj.Key,
        size: obj.Size,
        lastModified: obj.LastModified
      }));
    } else {
      const [files] = await this.gcsBucket.getFiles({
        prefix,
        maxResults
      });
      
      return files.map(file => ({
        key: file.name,
        size: parseInt(file.metadata.size),
        lastModified: file.metadata.updated
      }));
    }
  }
}

// Singleton instance
const storage = new StorageService();

module.exports = storage;
