// Concert list served by the backend.
// The home page asks for this list at /api/concerts.
const express = require('express');
const router = express.Router();

const CONCERTS = [
  { id: 1,  name: 'Arijit Singh Live in Delhi', genre: 'Bollywood',  city: 'Delhi',     mon: 'MAR', day: '27', date: '27 Mar 2027', time: '6:00 PM', venue: 'Jawaharlal Nehru Stadium', fromPrice: 3000, grad: ['#4f46e5','#1e1b4b'], motif: 'mic',    img: 'images/arijit-delhi.jpg' },
  { id: 2,  name: 'Sunburn Pop Night',          genre: 'Pop',        city: 'Mumbai',    mon: 'APR', day: '10', date: '10 Apr 2027', time: '7:00 PM', venue: 'NSCI Dome',                fromPrice: 4000, grad: ['#ec4899','#7c3aed'], motif: 'star',   img: 'images/sunburn-pop.jpg' },
  { id: 6,  name: 'Bollywood Night Show',       genre: 'Bollywood',  city: 'Mumbai',    mon: 'JUN', day: '12', date: '12 Jun 2027', time: '7:00 PM', venue: 'Grand Hall',               fromPrice: 2800, grad: ['#f43f5e','#7e22ce'], motif: 'spot',   img: 'images/bollywood-night.jpg' },
  { id: 7,  name: 'Rock The Night',             genre: 'Rock',       city: 'Bengaluru', mon: 'JUN', day: '25', date: '25 Jun 2027', time: '8:00 PM', venue: 'Open Air Amphitheatre',    fromPrice: 2200, grad: ['#b91c1c','#111827'], motif: 'guitar', img: 'images/rock-the-night.jpg' },
  { id: 9,  name: 'A.R. Rahman Live',           genre: 'Bollywood',  city: 'Chennai',   mon: 'JUL', day: '18', date: '18 Jul 2027', time: '6:30 PM', venue: 'Indoor Stadium',           fromPrice: 4500, grad: ['#06b6d4','#312e81'], motif: 'piano',  img: 'images/ar-rahman.jpg' },
  { id: 10, name: 'Electric Pulse',             genre: 'Electronic', city: 'Goa',       mon: 'AUG', day: '01', date: '01 Aug 2027', time: '9:00 PM', venue: 'Beach Arena',              fromPrice: 2500, grad: ['#22d3ee','#701a75'], motif: 'pulse',  img: 'images/electric-pulse.jpg' }
];

router.get('/', (req, res) => {
  res.json(CONCERTS);
});

router.delete('/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const index = CONCERTS.findIndex(c => c.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'Concert not found' });
  }
  CONCERTS.splice(index, 1);
  res.json({ deleted: id });
});
module.exports = router;