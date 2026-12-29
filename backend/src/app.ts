import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { ENV } from './config/env';
import { swaggerSpec } from './config/swagger';
import apiRouter from './routes';
import { errorHandler } from './middleware/errorHandler';
import { MetricsService } from './services/telemetry/metrics.service';
import { MediaStorageService } from './services/media/mediaStorage.service';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (Expo Go mobile app, Postman, curl) or configured origins
        if (!origin || ENV.corsOrigins.includes(origin) || ENV.nodeEnv === 'development') {
          return callback(null, true);
        }
        callback(new Error('Not allowed by CORS'));
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'varchlearn-backend', port: ENV.port });
  });

  app.get('/metrics', (req, res) => {
    const secret = process.env.METRICS_AUTH_SECRET;
    if (secret) {
      const authHeader = req.headers.authorization;
      const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : req.query.secret;
      if (token !== secret) {
        return res.status(401).send('# Unauthorized: Invalid metrics scrape authorization token\n');
      }
    }

    try {
      const text = MetricsService.getInstance().toPrometheusText();
      res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
      res.send(text);
    } catch (err: any) {
      res.status(500).send(`# Scrape error: ${err?.message || 'unknown error'}\n`);
    }
  });

  app.get('/api/v1/audio-assets/:fileName', MediaStorageService.serveAsset('audio'));
  app.head('/api/v1/audio-assets/:fileName', MediaStorageService.serveAsset('audio'));
  app.get('/api/v1/visual-assets/:fileName', MediaStorageService.serveAsset('visual'));
  app.head('/api/v1/visual-assets/:fileName', MediaStorageService.serveAsset('visual'));

  app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
  app.use('/api/v1', apiRouter);

  app.use(errorHandler);
  return app;
}
