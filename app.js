// app.js
// Simple REST API for CodeCraftHub: CRUD for courses using a JSON file as storage.
// - Port: 5000
// - Endpoints: /api/courses (POST, GET) and /api/courses/:id (GET, PUT, DELETE)
// - Course fields: id, name, description, target_date (YYYY-MM-DD), status, created_at
// - Data stored in courses.json (created automatically if missing)

'use strict';

const express = require('express');
const cors = require('cors');
const fs = require('fs').promises;
const path = require('path');

const app = express();
const PORT = 5000;

// Path to the data file (in the same directory as app.js)
const DATA_FILE = path.resolve(__dirname, 'courses.json');

// Allowed statuses for a course
const ALLOWED_STATUSES = ['Not Started', 'In Progress', 'Completed'];

// Middleware to parse JSON bodies
app.use(express.json());
app.use(cors());

/**
 * Ensure the data file exists.
 * If not, create it with an empty array [].
 * This runs once at startup to satisfy "auto-create courses.json".
 */
async function ensureDataFile() {
  try {
    // Check if the file exists
    await fs.access(DATA_FILE);
  } catch (err) {
    // File does not exist -> create directory (if needed) and the file
    try {
      await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
    } catch (e) {
      // Ignore mkdir errors (exists, etc.)
    }
    await fs.writeFile(DATA_FILE, '[]', 'utf8');
    console.log('Created new data file:', DATA_FILE);
  }
}

/**
 * Load courses from the JSON file.
 * Returns an array (empty if file is corrupted or empty).
 */
async function loadCourses() {
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data;
  } catch (err) {
    // If read or parse fails, try to recover by reinitializing to []
    console.error('Error loading courses.json. Reinitializing to an empty list.');
    try {
      await fs.writeFile(DATA_FILE, '[]', 'utf8');
    } catch (e) {
      // If we fail to write, propagate error to caller
      throw e;
    }
    return [];
  }
}

/**
 * Save the entire courses array back to the JSON file.
 */
async function saveCourses(courses) {
  try {
    const json = JSON.stringify(courses, null, 2);
    await fs.writeFile(DATA_FILE, json, 'utf8');
  } catch (err) {
    // Propagate to caller so it can respond with a 500
    throw err;
  }
}

/**
 * Validate a course payload for required fields and constraints.
 * Returns an array of error messages. If empty, payload is valid.
 */
function validateCoursePayload(payload) {
  const errors = [];
  if (!payload || typeof payload !== 'object') {
    errors.push('Request body must be a JSON object');
    return errors;
  }

  const { name, description, target_date, status } = payload;

  // Required fields
  if (name == null || name === '') errors.push('name is required');
  if (description == null || description === '') errors.push('description is required');
  if (target_date == null || target_date === '') errors.push('target_date is required');
  if (status == null || status === '') errors.push('status is required');

  // Field-specific rules
  if (target_date != null && !isValidDateYYYYMMDD(target_date)) {
    errors.push('target_date must be in YYYY-MM-DD format');
  }
  if (status != null && !ALLOWED_STATUSES.includes(status)) {
    errors.push(`status must be one of: ${ALLOWED_STATUSES.join(', ')}`);
  }

  return errors;
}

/**
 * Check if a string is a valid date in YYYY-MM-DD format.
 * It also ensures the date actually exists (e.g., 2023-02-30 is invalid).
 */
function isValidDateYYYYMMDD(dateStr) {
  if (typeof dateStr !== 'string') return false;
  const m = dateStr.match(/^\d{4}-\d{2}-\d{2}$/);
  if (!m) return false;
  const [year, month, day] = dateStr.split('-').map(Number);
  const dt = new Date(year, month - 1, day);
  // Verify the components round-trip to the same date
  return dt.getFullYear() === year && (dt.getMonth() + 1) === month && dt.getDate() === day;
}

/**
 * Initialize the app:
 * - Ensure the data file exists
 * - Then set up routes and start the server
 */
async function startServer() {
  await ensureDataFile(); // Guarantee courses.json exists

  // Routes

  // Create a new course
  // POST /api/courses
  app.post('/api/courses', async (req, res) => {
    try {
      const payload = req.body;
      const errors = validateCoursePayload(payload);
      if (errors.length > 0) {
        return res.status(400).json({ error: 'Invalid input', details: errors });
      }

      const courses = await loadCourses();

      // Auto-generate id (max existing id + 1, or 1 if no courses)
      const maxId = courses.length ? Math.max(...courses.map(c => c.id)) : 0;
      const newCourse = {
        id: maxId + 1,
        name: payload.name,
        description: payload.description,
        target_date: payload.target_date,
        status: payload.status,
        created_at: new Date().toISOString()
      };

      courses.push(newCourse);
      await saveCourses(courses);

      res.status(201).json(newCourse);
    } catch (err) {
      console.error('Error in POST /api/courses:', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Get all courses
  // GET /api/courses
  app.get('/api/courses', async (req, res) => {
    try {
      const courses = await loadCourses();
      res.json(courses);
    } catch (err) {
      console.error('Error in GET /api/courses:', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Get a single course by id
  // GET /api/courses/:id
  app.get('/api/courses/:id', async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) return res.status(400).json({ error: 'Invalid id' });

      const courses = await loadCourses();
      const course = courses.find(c => c.id === id);
      if (!course) return res.status(404).json({ error: 'Course not found' });

      res.json(course);
    } catch (err) {
      console.error('Error in GET /api/courses/:id:', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Update (replace) a course completely
  // PUT /api/courses/:id
  app.put('/api/courses/:id', async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) return res.status(400).json({ error: 'Invalid id' });

      const payload = req.body;
      const errors = validateCoursePayload(payload);
      if (errors.length > 0) return res.status(400).json({ error: 'Invalid input', details: errors });

      const courses = await loadCourses();
      const index = courses.findIndex(c => c.id === id);
      if (index === -1) return res.status(404).json({ error: 'Course not found' });

      // Preserve created_at from existing, update other fields
      const existing = courses[index];
      const updated = {
        id,
        name: payload.name,
        description: payload.description,
        target_date: payload.target_date,
        status: payload.status,
        created_at: existing.created_at
      };

      courses[index] = updated;
      await saveCourses(courses);

      res.json(updated);
    } catch (err) {
      console.error('Error in PUT /api/courses/:id:', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Delete a course
  // DELETE /api/courses/:id
  app.delete('/api/courses/:id', async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) return res.status(400).json({ error: 'Invalid id' });

      const courses = await loadCourses();
      const index = courses.findIndex(c => c.id === id);
      if (index === -1) return res.status(404).json({ error: 'Course not found' });

      courses.splice(index, 1);
      await saveCourses(courses);

      // 204 No Content on successful deletion
      res.status(204).send();
    } catch (err) {
      console.error('Error in DELETE /api/courses/:id:', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Start listening after routes are defined
  app.listen(PORT, () => {
    console.log(`CodeCraftHub server is running on http://localhost:${PORT}`);
  });
}

// Start the server (and ensure data file first)
startServer().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});