export default {
  default: {
{{#if (eq queue_provider "database")}}
    provider: 'database',
    config: {
      db_connection: 'default',
      queue_table: 'queue_messages',
      listen_interval: 60, // seconds
      message_limit: 10,
      max_retry_count: 5,
    },
{{else if (eq queue_provider "redis")}}
    provider: 'redis',
    config: {
      url: process.env.REDIS_URL || 'redis://localhost:6379',
    },
{{else if (eq queue_provider "sqs")}}
    provider: 'sqs',
    config: {
      region: process.env.AWS_REGION || 'us-east-1',
      // credentials are loaded from env vars
    },
{{else if (eq queue_provider "amqp")}}
    provider: 'amqp',
    config: {
      url: process.env.AMQP_URL || 'amqp://localhost',
    },
{{else if (eq queue_provider "azure_service_bus")}}
    provider: 'azure_service_bus',
    config: {
      connectionString: process.env.AZURE_SERVICE_BUS_CONNECTION_STRING,
    },
{{else if (eq queue_provider "google_pubsub")}}
    provider: 'google_pubsub',
    config: {
      projectId: process.env.GOOGLE_CLOUD_PROJECT,
    },
{{else}}
    provider: 'memory',
    config: {
      interval: 10_000, // milliseconds
    },
{{/if}}
  },
};

export const $test = {
  default: {
    provider: 'memory',
    config: {},
  },
};
