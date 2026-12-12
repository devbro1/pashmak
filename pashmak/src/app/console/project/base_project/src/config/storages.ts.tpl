{{#if (eq storage_provider "local")}}
import path from 'path';

{{/if}}
export default {
  default: {
{{#if (eq storage_provider "s3")}}
    provider: 's3',
    config: {
      bucket: process.env.S3_BUCKET || '',
      region: process.env.AWS_REGION || 'us-east-1',
      // credentials are loaded from env vars
    },
{{else if (eq storage_provider "gcp")}}
    provider: 'gcp',
    config: {
      bucket: process.env.GCP_BUCKET || '',
      projectId: process.env.GOOGLE_CLOUD_PROJECT,
    },
{{else if (eq storage_provider "azure")}}
    provider: 'azure',
    config: {
      accountName: process.env.AZURE_STORAGE_ACCOUNT || '',
      accountKey: process.env.AZURE_STORAGE_KEY,
      containerName: process.env.AZURE_STORAGE_CONTAINER || '',
    },
{{else if (eq storage_provider "ftp")}}
    provider: 'ftp',
    config: {
      host: process.env.FTP_HOST || 'localhost',
      port: parseInt(process.env.FTP_PORT || '21'),
      user: process.env.FTP_USER,
      password: process.env.FTP_PASSWORD,
    },
{{else if (eq storage_provider "sftp")}}
    provider: 'sftp',
    config: {
      host: process.env.SFTP_HOST || 'localhost',
      port: parseInt(process.env.SFTP_PORT || '22'),
      username: process.env.SFTP_USER,
      password: process.env.SFTP_PASSWORD,
    },
{{else}}
    provider: 'local',
    config: {
      basePath: path.join(process.cwd(), 'storage', 'app'),
    },
{{/if}}
  },
};
