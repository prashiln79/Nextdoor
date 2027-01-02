module.exports = {
  apps: [
    {
      name: 'goa-connect-push-server',
      script: './dist/index.js',
      node_args: '--env-file-if-exists=.env',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 20,
      min_uptime: '10s',
      restart_delay: 5000,
      max_memory_restart: '512M',
      kill_timeout: 15000,
      listen_timeout: 10000,
      env: {
        NODE_ENV: 'production',
      },
      out_file: '/Users/Shared/goa-connect-push/logs/out.log',
      error_file: '/Users/Shared/goa-connect-push/logs/error.log',
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
    },
  ],
};
