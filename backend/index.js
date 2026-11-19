const { generateWorkshop } = require('./services/generator');
const Lesson = require('./models/Lesson');
const Workshop = require('./models/Workshop');

const express = require('express');

const mongoose = require('mongoose');

const app = express();
app.use(express.json());
const PORT = 3000;

// Connect to MongoDB
mongoose.connect('mongodb://localhost:27017/devlab')
  .then(() => {
    console.log('Connected to MongoDB');
  })
  .catch((err) => {
    console.log('MongoDB connection failed:', err.message);
  });

app.get('/', (req, res) => {
  res.send('Hello from DevLab backend!');
});
app.get('/lessons', async (req, res) => {
  const lessons = await Lesson.find();
  res.json(lessons);
});
app.post('/lessons', async (req, res) => {
  const lesson = await Lesson.create(req.body);
  res.status(201).json(lesson);
});

// List all workshops (only topic and title, not the full content)
app.get('/workshops', async (req, res) => {
  const workshops = await Workshop.find().select('topic title createdAt');
  res.json(workshops);
});

// Get one full workshop by its id
app.get('/workshops/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ error: 'Invalid workshop id' });
  }
  const workshop = await Workshop.findById(req.params.id);
  if (!workshop) {
    return res.status(404).json({ error: 'Workshop not found' });
  }
  res.json(workshop);
});

// Save a workshop. Data that does not match the schema is rejected with 400.
app.post('/workshops', async (req, res) => {
  try {
    const workshop = await Workshop.create(req.body);
    res.status(201).json(workshop);
  } catch (err) {
    if (err.name === 'ValidationError') {
      return res.status(400).json({ error: err.message });
    }
    throw err;
  }
});
app.post('/workshops/generate', async (req, res) => {
  const topic = req.body?.topic;

  if (typeof topic !== 'string' || topic.trim() === '') {
    return res.status(400).json({ error: 'topic is required' });
  }
  try {
    const key = topic.trim().toLowerCase();                  // 1. make the key

    const existing = await Workshop.findOne({ topicKey: key });  // 2. look in the fridge
    if (existing) {
      return res.status(200).json(existing);                 // 3. found -> old workshop, free
    }

    const data = await generateWorkshop(key);                // 4. not found -> cook makes it
    const workshop = await Workshop.create({ ...data, topicKey: key });  // 5. save with OUR label
    res.status(201).json(workshop);
  } catch (err) {
    // Step 2: the cook said the topic is junk -> client mistake -> 400 (not our fault, so not 5xx)
    if (err.code === 'NOT_A_TOPIC') {
      console.log('Topic rejected:', err.message);
      return res.status(400).json({ error: 'This does not look like a real learning topic. Please try another topic.' });
    }
    console.log('Workshop generation failed:', err.message);
    return res.status(502).json({ error: 'Could not generate the workshop. Please try again.' });
  }
});

app.listen(PORT, () => {
  console.log(`DevLab backend running on http://localhost:${PORT}`);
});