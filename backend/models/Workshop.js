const mongoose = require('mongoose');

// One MCQ: a question, its options, and which option is correct
const mcqSchema = new mongoose.Schema(
  {
    question: { type: String, required: true },
    options: {
      type: [String],
      required: true,
      validate: {
        validator: function (arr) {
          return arr.length >= 2;
        },
        message: 'An MCQ needs at least 2 options',
      },
    },
    correctIndex: {
      type: Number,
      required: true,
      validate: {
        validator: function (value) {
          return Number.isInteger(value) && value >= 0 && value < this.options.length;
        },
        message: 'correctIndex must point to one of the options',
      },
    },
  },
  { _id: false }
);

// The practical work the learner does in the terminal
const practicalSchema = new mongoose.Schema(
  {
    instruction:    { type: String, required: true }, // what the learner must do
    image:          { type: String, required: true }, // container image, e.g. "redis:8"
    checkCommand:   { type: String, required: true }, // command the checker runs in the container
    expectedOutput: { type: String, required: true }, // output that means "correct"
    hints:          { type: [String], default: [] },
  },
  { _id: false }
);

// One sub topic: explanation + MCQs + one practical
const subtopicSchema = new mongoose.Schema({
  title:       { type: String, required: true },
  explanation: { type: String, required: true },
  mcqs:        { type: [mcqSchema], default: [] },
  practical:   { type: practicalSchema, required: true },
});

// The whole workshop
const workshopSchema = new mongoose.Schema(
  {
    topic:     { type: String, required: true }, // topic name written by the AI
    topicKey:  { type: String },                  // our clean key: trim + lowercase (made by the route)
    title:     { type: String, required: true }, // title written by the AI
    subtopics: { type: [subtopicSchema], default: [] },
  },
  { timestamps: true }
);

const Workshop = mongoose.model('Workshop', workshopSchema);

module.exports = Workshop;