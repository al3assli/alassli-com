/**
 * Job Scheduler Service
 * Runs scheduled jobs using node-cron (for environments without pg_cron)
 * Also provides a programmatic API for job management
 */

import cron from 'node-cron';
import { JOB_HANDLERS, runJob, triggerJobViaAPI } from './handlers.js';

class JobScheduler {
  constructor() {
    this.jobs = new Map(); // jobName -> { task, config }
    this.running = new Set(); // jobNames currently running
  }

  /**
   * Register a job with cron schedule
   * @param {string} jobName - Must match a key in JOB_HANDLERS
   * @param {string} cronExpression - e.g., '0 2 * * *' for daily at 02:00
   * @param {object} options - { enabled: true, options: {} }
   */
  register(jobName, cronExpression, options = {}) {
    if (!JOB_HANDLERS[jobName]) {
      throw new Error(`Unknown job handler: ${jobName}`);
    }

    const { enabled = true, jobOptions = {} } = options;

    if (this.jobs.has(jobName)) {
      this.unregister(jobName);
    }

    if (!enabled) {
      console.log(`[SCHEDULER] Job ${jobName} registered but disabled`);
      this.jobs.set(jobName, { task: null, config: { cronExpression, enabled: false, jobOptions } });
      return;
    }

    try {
      const task = cron.schedule(cronExpression, async () => {
        if (this.running.has(jobName)) {
          console.warn(`[SCHEDULER] Job ${jobName} skipped - previous run still in progress`);
          return;
        }

        this.running.add(jobName);
        console.log(`[SCHEDULER] Running scheduled job: ${jobName}`);
        
        try {
          await runJob(jobName, jobOptions);
        } catch (error) {
          console.error(`[SCHEDULER] Job ${jobName} failed:`, error);
        } finally {
          this.running.delete(jobName);
        }
      }, {
        scheduled: true,
        timezone: 'Asia/Riyadh' // KSA timezone
      });

      this.jobs.set(jobName, { task, config: { cronExpression, enabled: true, jobOptions } });
      console.log(`[SCHEDULER] Registered job: ${jobName} (${cronExpression})`);
    } catch (error) {
      console.error(`[SCHEDULER] Failed to register job ${jobName}:`, error);
      throw error;
    }
  }

  /**
   * Unregister a job
   */
  unregister(jobName) {
    const job = this.jobs.get(jobName);
    if (job?.task) {
      job.task.stop();
    }
    this.jobs.delete(jobName);
    console.log(`[SCHEDULER] Unregistered job: ${jobName}`);
  }

  /**
   * Enable/disable a registered job
   */
  setEnabled(jobName, enabled) {
    const job = this.jobs.get(jobName);
    if (!job) throw new Error(`Job not registered: ${jobName}`);
    
    if (enabled && !job.config.enabled) {
      this.register(jobName, job.config.cronExpression, { enabled: true, jobOptions: job.config.jobOptions });
    } else if (!enabled && job.config.enabled) {
      this.unregister(jobName);
      this.jobs.set(jobName, { task: null, config: { ...job.config, enabled: false } });
    }
  }

  /**
   * Get status of all jobs
   */
  getStatus() {
    const status = {};
    for (const [name, job] of this.jobs) {
      status[name] = {
        enabled: job.config.enabled,
        cronExpression: job.config.cronExpression,
        running: this.running.has(name),
        nextRun: null // node-cron doesn't expose nextRun on task
      };
    }
    return status;
  }

  /**
   * Manually trigger a job
   */
  async trigger(jobName, options = {}) {
    if (!JOB_HANDLERS[jobName]) {
      throw new Error(`Unknown job: ${jobName}`);
    }
    return runJob(jobName, options);
  }

  /**
   * Start all enabled jobs
   */
  startAll() {
    for (const [name, job] of this.jobs) {
      if (job.config.enabled && !job.task) {
        this.register(name, job.config.cronExpression, { 
          enabled: true, 
          jobOptions: job.config.jobOptions 
        });
      }
    }
  }

  /**
   * Stop all jobs
   */
  stopAll() {
    for (const [name] of this.jobs) {
      this.unregister(name);
    }
  }

  /**
   * Register default production jobs
   */
  registerDefaultJobs() {
    // Daily at 02:00 - Subscription renewals
    this.register('subscription_renewal', '0 2 * * *', { 
      jobOptions: { dryRun: false } 
    });

    // Daily at 02:30 - Invoice generation
    this.register('invoice_generation', '30 2 * * *', { 
      jobOptions: { dryRun: false } 
    });

    // Hourly - Usage aggregation
    this.register('usage_aggregation', '0 * * * *', { 
      jobOptions: { hoursBack: 2, dryRun: false } 
    });

    // Every 6 hours - Usage alerts
    this.register('usage_alerts', '0 */6 * * *', { 
      jobOptions: { dryRun: false } 
    });

    // Daily at 03:00 - Past due notifications
    this.register('past_due_notification', '0 3 * * *', { 
      jobOptions: { dryRun: false } 
    });

    // Daily at 03:30 - Trial ending notifications
    this.register('trial_ending_notification', '30 3 * * *', { 
      jobOptions: { dryRun: false } 
    });

    // Daily at 04:00 - Payout processing
    this.register('payout_processing', '0 4 * * *', { 
      jobOptions: { dryRun: false } 
    });

    // Weekly Monday 05:00 - KYC expiry check
    this.register('kyc_expiry_check', '0 5 * * 1', { 
      jobOptions: { dryRun: false } 
    });

    // Daily at 05:30 - Cleanup
    this.register('cleanup_expired_sessions', '30 5 * * *', { 
      jobOptions: { dryRun: false } 
    });

    console.log('[SCHEDULER] All default production jobs registered');
  }
}

// Singleton instance
let schedulerInstance = null;

export function getScheduler() {
  if (!schedulerInstance) {
    schedulerInstance = new JobScheduler();
  }
  return schedulerInstance;
}

export function resetScheduler() {
  if (schedulerInstance) {
    schedulerInstance.stopAll();
    schedulerInstance = null;
  }
}

// =====================================================================
// EXPRESS/FASTIFY INTEGRATION HELPER
// =====================================================================

export function createJobRoutes(scheduler = getScheduler()) {
  return {
    // GET /api/v1/admin/jobs - List all jobs with status
    'GET /api/v1/admin/jobs': async (req, res) => {
      const status = scheduler.getStatus();
      res.json({ data: status });
    },

    // POST /api/v1/admin/jobs/:jobName/trigger - Manually trigger a job
    'POST /api/v1/admin/jobs/:jobName/trigger': async (req, res) => {
      const { jobName } = req.params;
      const options = req.body || {};
      
      try {
        const result = await scheduler.trigger(jobName, options);
        res.json({ data: result, message: `Job ${jobName} triggered` });
      } catch (error) {
        res.status(400).json({ error: error.message });
      }
    },

    // PATCH /api/v1/admin/jobs/:jobName - Enable/disable job
    'PATCH /api/v1/admin/jobs/:jobName': async (req, res) => {
      const { jobName } = req.params;
      const { enabled } = req.body;
      
      if (typeof enabled !== 'boolean') {
        return res.status(400).json({ error: 'enabled (boolean) required' });
      }
      
      try {
        scheduler.setEnabled(jobName, enabled);
        res.json({ data: { jobName, enabled }, message: `Job ${enabled ? 'enabled' : 'disabled'}` });
      } catch (error) {
        res.status(400).json({ error: error.message });
      }
    },

    // POST /api/v1/admin/jobs/register - Register new job
    'POST /api/v1/admin/jobs/register': async (req, res) => {
      const { jobName, cronExpression, enabled = true, options = {} } = req.body;
      
      if (!jobName || !cronExpression) {
        return res.status(400).json({ error: 'jobName and cronExpression required' });
      }
      
      try {
        scheduler.register(jobName, cronExpression, { enabled, jobOptions: options });
        res.json({ data: { jobName, cronExpression, enabled }, message: 'Job registered' });
      } catch (error) {
        res.status(400).json({ error: error.message });
      }
    },

    // DELETE /api/v1/admin/jobs/:jobName - Unregister job
    'DELETE /api/v1/admin/jobs/:jobName': async (req, res) => {
      const { jobName } = req.params;
      scheduler.unregister(jobName);
      res.json({ data: { jobName }, message: 'Job unregistered' });
    }
  };
}

export { JobScheduler };