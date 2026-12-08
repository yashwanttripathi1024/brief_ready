import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';

export async function registerSamplesRoutes(
  app: FastifyInstance,
  _config: AppConfig,
): Promise<void> {
  app.get('/api/samples', async () => {
    return {
      samples: [
        {
          id: 'sample-website',
          label: 'Website brief',
          domain: 'website',
          text: 'Need a modern website with 5 pages, contact form, blog. Deadline in 4 weeks. Budget around rs. 50000. Like thedesigninspiration.com visually.',
        },
        {
          id: 'sample-video',
          label: 'Video brief',
          domain: 'video',
          text: 'Make a 60 second Instagram reel. Use stock footage. Modern music. Deadline next Friday. Budget around rs. 25000.',
        },
        {
          id: 'sample-vague',
          label: 'Vague brief',
          domain: 'website',
          text: 'Build me a clean premium website asap. Make it viral. Like that one site we discussed.',
        },
      ],
    };
  });
}
