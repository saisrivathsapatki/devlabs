const mongoose = require('mongoose');

const lessonSchema = new mongoose.Schema(
  {
    title:   { type: String, required: true },
    topic:   { type: String, required: true },
    summary: { type: String },
    content: { type: String },
  },
  { timestamps: true }
);

const Lesson = mongoose.model('Lesson', lessonSchema);

module.exports = Lesson;