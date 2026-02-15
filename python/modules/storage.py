"""
Storage Module
S3/GCS adapter for Python workers
"""

import os
import boto3
import json
import hashlib
from typing import Dict, Any, Optional, BinaryIO
from dataclasses import dataclass
from urllib.parse import urlparse

@dataclass
class StorageConfig:
    provider: str  # 's3' or 'gcs'
    bucket: str
    region: str = 'us-east-1'
    endpoint: str = None
    access_key: str = None
    secret_key: str = None

def get_storage_config() -> StorageConfig:
    """Get storage configuration from environment"""
    provider = os.getenv('STORAGE_PROVIDER', 's3')
    
    return StorageConfig(
        provider=provider,
        bucket=os.getenv('STORAGE_BUCKET', 'virtual-employee-media'),
        region=os.getenv('STORAGE_REGION', os.getenv('AWS_REGION', 'us-east-1')),
        endpoint=os.getenv('STORAGE_ENDPOINT'),
        access_key=os.getenv('AWS_ACCESS_KEY_ID'),
        secret_key=os.getenv('AWS_SECRET_ACCESS_KEY')
    )

class StorageClient:
    """Storage client abstraction for S3/GCS"""
    
    def __init__(self, config: StorageConfig = None):
        self.config = config or get_storage_config()
        self._client = None
    
    @property
    def client(self):
        if self._client is None:
            if self.config.provider == 's3':
                client_kwargs = {
                    'region_name': self.config.region
                }
                if self.config.endpoint:
                    client_kwargs['endpoint_url'] = self.config.endpoint
                if self.config.access_key and self.config.secret_key:
                    client_kwargs['aws_access_key_id'] = self.config.access_key
                    client_kwargs['aws_secret_access_key'] = self.config.secret_key
                
                self._client = boto3.client('s3', **client_kwargs)
            
            elif self.config.provider == 'gcs':
                from google.cloud import storage
                self._client = storage.Client()
            
            else:
                raise ValueError(f"Unknown storage provider: {self.config.provider}")
        
        return self._client
    
    def upload_file(
        self,
        local_path: str,
        remote_key: str,
        content_type: str = None,
        metadata: Dict[str, str] = None
    ) -> Dict[str, Any]:
        """
        Upload file to storage
        
        Args:
            local_path: Local file path
            remote_key: Remote storage key
            content_type: Content type (auto-detected if None)
            metadata: Custom metadata
        
        Returns:
            Upload result with URL
        """
        if content_type is None:
            import mimetypes
            content_type, _ = mimetypes.guess_type(local_path)
            content_type = content_type or 'application/octet-stream'
        
        file_size = os.path.getsize(local_path)
        
        if self.config.provider == 's3':
            extra_args = {'ContentType': content_type}
            if metadata:
                extra_args['Metadata'] = metadata
            
            self.client.upload_file(
                local_path,
                self.config.bucket,
                remote_key,
                ExtraArgs=extra_args
            )
            
            url = f"s3://{self.config.bucket}/{remote_key}"
        
        elif self.config.provider == 'gcs':
            bucket = self.client.bucket(self.config.bucket)
            blob = bucket.blob(remote_key)
            
            blob.content_type = content_type
            if metadata:
                blob.metadata = metadata
            
            blob.upload_from_filename(local_path)
            
            url = f"gs://{self.config.bucket}/{remote_key}"
        
        return {
            'key': remote_key,
            'url': url,
            'content_type': content_type,
            'size_bytes': file_size,
            'bucket': self.config.bucket
        }
    
    def download_file(
        self,
        remote_key: str,
        local_path: str
    ) -> Dict[str, Any]:
        """
        Download file from storage
        
        Args:
            remote_key: Remote storage key
            local_path: Local destination path
        
        Returns:
            Download result
        """
        os.makedirs(os.path.dirname(local_path), exist_ok=True)
        
        if self.config.provider == 's3':
            self.client.download_file(
                self.config.bucket,
                remote_key,
                local_path
            )
        
        elif self.config.provider == 'gcs':
            bucket = self.client.bucket(self.config.bucket)
            blob = bucket.blob(remote_key)
            blob.download_to_filename(local_path)
        
        return {
            'key': remote_key,
            'local_path': local_path,
            'size_bytes': os.path.getsize(local_path)
        }
    
    def upload_bytes(
        self,
        data: bytes,
        remote_key: str,
        content_type: str = 'application/octet-stream',
        metadata: Dict[str, str] = None
    ) -> Dict[str, Any]:
        """
        Upload bytes directly to storage
        
        Args:
            data: Bytes to upload
            remote_key: Remote storage key
            content_type: Content type
            metadata: Custom metadata
        
        Returns:
            Upload result
        """
        import io
        
        if self.config.provider == 's3':
            extra_args = {'ContentType': content_type}
            if metadata:
                extra_args['Metadata'] = metadata
            
            self.client.upload_fileobj(
                io.BytesIO(data),
                self.config.bucket,
                remote_key,
                ExtraArgs=extra_args
            )
            
            url = f"s3://{self.config.bucket}/{remote_key}"
        
        elif self.config.provider == 'gcs':
            bucket = self.client.bucket(self.config.bucket)
            blob = bucket.blob(remote_key)
            
            blob.content_type = content_type
            if metadata:
                blob.metadata = metadata
            
            blob.upload_from_string(data)
            
            url = f"gs://{self.config.bucket}/{remote_key}"
        
        return {
            'key': remote_key,
            'url': url,
            'content_type': content_type,
            'size_bytes': len(data),
            'bucket': self.config.bucket
        }
    
    def download_bytes(self, remote_key: str) -> bytes:
        """
        Download file as bytes
        
        Args:
            remote_key: Remote storage key
        
        Returns:
            File contents as bytes
        """
        import io
        
        if self.config.provider == 's3':
            buffer = io.BytesIO()
            self.client.download_fileobj(
                self.config.bucket,
                remote_key,
                buffer
            )
            return buffer.getvalue()
        
        elif self.config.provider == 'gcs':
            bucket = self.client.bucket(self.config.bucket)
            blob = bucket.blob(remote_key)
            return blob.download_as_bytes()
    
    def delete_file(self, remote_key: str) -> bool:
        """
        Delete file from storage
        
        Args:
            remote_key: Remote storage key
        
        Returns:
            True if deleted
        """
        if self.config.provider == 's3':
            self.client.delete_object(
                Bucket=self.config.bucket,
                Key=remote_key
            )
        
        elif self.config.provider == 'gcs':
            bucket = self.client.bucket(self.config.bucket)
            blob = bucket.blob(remote_key)
            blob.delete()
        
        return True
    
    def file_exists(self, remote_key: str) -> bool:
        """
        Check if file exists
        
        Args:
            remote_key: Remote storage key
        
        Returns:
            True if exists
        """
        try:
            if self.config.provider == 's3':
                self.client.head_object(
                    Bucket=self.config.bucket,
                    Key=remote_key
                )
                return True
            
            elif self.config.provider == 'gcs':
                bucket = self.client.bucket(self.config.bucket)
                blob = bucket.blob(remote_key)
                return blob.exists()
        
        except Exception:
            return False
    
    def get_metadata(self, remote_key: str) -> Dict[str, Any]:
        """
        Get file metadata
        
        Args:
            remote_key: Remote storage key
        
        Returns:
            File metadata
        """
        if self.config.provider == 's3':
            response = self.client.head_object(
                Bucket=self.config.bucket,
                Key=remote_key
            )
            
            return {
                'key': remote_key,
                'size_bytes': response.get('ContentLength', 0),
                'content_type': response.get('ContentType', ''),
                'last_modified': response.get('LastModified'),
                'etag': response.get('ETag', '').strip('"'),
                'metadata': response.get('Metadata', {})
            }
        
        elif self.config.provider == 'gcs':
            bucket = self.client.bucket(self.config.bucket)
            blob = bucket.blob(remote_key)
            blob.reload()
            
            return {
                'key': remote_key,
                'size_bytes': blob.size,
                'content_type': blob.content_type,
                'last_modified': blob.updated,
                'etag': blob.etag,
                'metadata': blob.metadata or {}
            }
    
    def list_files(
        self,
        prefix: str = '',
        max_keys: int = 1000
    ) -> list:
        """
        List files with prefix
        
        Args:
            prefix: Key prefix
            max_keys: Maximum files to return
        
        Returns:
            List of file keys
        """
        files = []
        
        if self.config.provider == 's3':
            paginator = self.client.get_paginator('list_objects_v2')
            
            for page in paginator.paginate(
                Bucket=self.config.bucket,
                Prefix=prefix,
                PaginationConfig={'MaxItems': max_keys}
            ):
                for obj in page.get('Contents', []):
                    files.append({
                        'key': obj['Key'],
                        'size_bytes': obj['Size'],
                        'last_modified': obj['LastModified']
                    })
        
        elif self.config.provider == 'gcs':
            bucket = self.client.bucket(self.config.bucket)
            
            for blob in bucket.list_blobs(prefix=prefix, max_results=max_keys):
                files.append({
                    'key': blob.name,
                    'size_bytes': blob.size,
                    'last_modified': blob.updated
                })
        
        return files
    
    def generate_presigned_url(
        self,
        remote_key: str,
        operation: str = 'get',
        expires_in: int = 3600
    ) -> str:
        """
        Generate presigned URL
        
        Args:
            remote_key: Remote storage key
            operation: 'get' or 'put'
            expires_in: URL expiration in seconds
        
        Returns:
            Presigned URL
        """
        if self.config.provider == 's3':
            client_method = 'get_object' if operation == 'get' else 'put_object'
            
            return self.client.generate_presigned_url(
                client_method,
                Params={
                    'Bucket': self.config.bucket,
                    'Key': remote_key
                },
                ExpiresIn=expires_in
            )
        
        elif self.config.provider == 'gcs':
            bucket = self.client.bucket(self.config.bucket)
            blob = bucket.blob(remote_key)
            
            method = 'GET' if operation == 'get' else 'PUT'
            
            return blob.generate_signed_url(
                expiration=expires_in,
                method=method
            )

def get_job_paths(job_id: str) -> Dict[str, str]:
    """
    Get storage paths for a job
    
    Args:
        job_id: Job identifier
    
    Returns:
        Dictionary of storage paths
    """
    return {
        'raw': f"raw/{job_id}/",
        'work': f"work/{job_id}/",
        'outputs': f"outputs/{job_id}/",
        'manifests': f"manifests/{job_id}/",
        'thumbnails': f"thumbnails/{job_id}/"
    }

def upload_job_asset(
    client: StorageClient,
    job_id: str,
    local_path: str,
    asset_type: str,
    filename: str = None
) -> Dict[str, Any]:
    """
    Upload job asset to appropriate path
    
    Args:
        client: Storage client
        job_id: Job identifier
        local_path: Local file path
        asset_type: Type of asset (raw, work, output, manifest, thumbnail)
        filename: Override filename
    
    Returns:
        Upload result
    """
    paths = get_job_paths(job_id)
    
    if asset_type not in paths:
        raise ValueError(f"Unknown asset type: {asset_type}")
    
    if filename is None:
        filename = os.path.basename(local_path)
    
    remote_key = f"{paths[asset_type]}{filename}"
    
    return client.upload_file(local_path, remote_key)

def upload_job_manifest(
    client: StorageClient,
    job_id: str,
    manifest: Dict[str, Any]
) -> Dict[str, Any]:
    """
    Upload job manifest
    
    Args:
        client: Storage client
        job_id: Job identifier
        manifest: Manifest data
    
    Returns:
        Upload result
    """
    paths = get_job_paths(job_id)
    remote_key = f"{paths['manifests']}manifest.json"
    
    manifest_bytes = json.dumps(manifest, indent=2, default=str).encode('utf-8')
    
    return client.upload_bytes(
        manifest_bytes,
        remote_key,
        content_type='application/json'
    )

def download_job_asset(
    client: StorageClient,
    job_id: str,
    asset_type: str,
    filename: str,
    local_dir: str
) -> str:
    """
    Download job asset to local directory
    
    Args:
        client: Storage client
        job_id: Job identifier
        asset_type: Type of asset
        filename: Filename to download
        local_dir: Local directory
    
    Returns:
        Local file path
    """
    paths = get_job_paths(job_id)
    remote_key = f"{paths[asset_type]}{filename}"
    local_path = os.path.join(local_dir, filename)
    
    client.download_file(remote_key, local_path)
    
    return local_path

# Global client instance
_storage_client: Optional[StorageClient] = None

def get_storage_client() -> StorageClient:
    """Get global storage client instance"""
    global _storage_client
    if _storage_client is None:
        _storage_client = StorageClient()
    return _storage_client

if __name__ == '__main__':
    # Test configuration
    config = get_storage_config()
    print(f"Storage provider: {config.provider}")
    print(f"Bucket: {config.bucket}")
    print(f"Region: {config.region}")
