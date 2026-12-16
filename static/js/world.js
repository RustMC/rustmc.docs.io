/*
 * The landscape at the top of the home page: a small world seen from the
 * side, grown from the seed in the form. It only illustrates what a seed
 * does; it is not RustMC's generator.
 *
 * Done: hills, snow, lakes, trees and ores from seeded noise; sun or
 * moon by theme; the world appears chunk by chunk when it is grown.
 * Without this script the page shows a plain sky above a strip of grass.
 */
(function () {
  var SCALE = 3; // screen pixels per art pixel
  var BLOCK = 8; // art pixels per block
  var CHUNK = 8; // blocks that appear together
  var CHUNK_MS = 45;

  var AIR = 0, GRASS = 1, DIRT = 2, STONE = 3, WATER = 4, SAND = 5, LOG = 6, LEAVES = 7,
    SNOW = 8, COAL = 9, COPPER = 10, BLOSSOM = 11;
  // Base, dark and light shade of every block.
  var SHADES = {};
  SHADES[GRASS] = ["#7b5638", "#6d4b30", "#87613f"];
  SHADES[DIRT] = ["#7b5638", "#6d4b30", "#87613f"];
  SHADES[STONE] = ["#777a78", "#6d706e", "#828583"];
  SHADES[WATER] = ["#3d74c4", "#376ab5", "#4a82d2"];
  SHADES[SAND] = ["#dccf9d", "#cfc18c", "#e8dcb0"];
  SHADES[LOG] = ["#60482c", "#503b23", "#6f5536"];
  SHADES[LEAVES] = ["#3f7a2c", "#346824", "#4c8a37"];
  SHADES[SNOW] = ["#777a78", "#6d706e", "#828583"];
  SHADES[COAL] = SHADES[STONE];
  SHADES[COPPER] = SHADES[STONE];
  SHADES[BLOSSOM] = ["#e7a3c4", "#d98cb2", "#f2bdd6"];
  var TOPS = {};
  TOPS[GRASS] = ["#5b9a3c", "#4f8a33", "#6bab49"];
  TOPS[SNOW] = ["#f2f6f8", "#dfe7ec", "#ffffff"];
  var NIGHT = "rgba(13, 20, 48, 0.5)";

  /* Seeds are numbers or words, as in the game. */
  function seedOf(text) {
    var hash = 2166136261;
    for (var i = 0; i < text.length; i++) {
      hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    }
    return hash >>> 0;
  }

  function random(seed, x, y) {
    var h = Math.imul(seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263), 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function smooth(seed, x, y) {
    var x0 = Math.floor(x), y0 = Math.floor(y), u = x - x0, v = y - y0;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    var top = random(seed, x0, y0) * (1 - u) + random(seed, x0 + 1, y0) * u;
    var low = random(seed, x0, y0 + 1) * (1 - u) + random(seed, x0 + 1, y0 + 1) * u;
    return top * (1 - v) + low * v;
  }

  /* Blocks by column from the top; the last row meets the dirt of the page. */
  function grow(seed, columns, rows) {
    var world = [];
    var sea = rows - 4;
    var blossom = random(seed, 1, 1) < 0.35;
    var surface = [];
    for (var x = 0; x < columns; x++) {
      // Low under the text on the left, hills and peaks on the right.
      var rise = columns < 40 ? 0.25 : Math.min(1, Math.max(0, x / columns - 0.45) * 3);
      var height = 1.5 + smooth(seed, x / 8, 9) * 4 + rise * smooth(seed, x / 13, 0) * 13;
      surface[x] = Math.round(rows - height);
      world[x] = [];
      for (var y = 0; y < rows; y++) {
        var depth = y - surface[x];
        var peak = surface[x] < rows - 11;
        var block = AIR;
        if (depth === 0) {
          block = surface[x] >= sea ? SAND : peak ? SNOW : GRASS;
        } else if (depth > 0) {
          var rock = peak ? y < rows - 4 : smooth(seed + 7, x / 4, y / 2) > 0.74;
          block = rock ? STONE : DIRT;
          if (block === STONE && random(seed + 3, x, y) < 0.1) {
            block = random(seed + 4, x, y) < 0.6 ? COAL : COPPER;
          }
        } else if (y >= sea) {
          block = WATER;
        }
        world[x][y] = block;
      }
    }
    for (x = 3; x < columns - 3; x++) {
      if (world[x][surface[x]] !== GRASS || random(seed + 5, x, 0) > 0.2) {
        continue;
      }
      var trunk = 3 + Math.floor(random(seed + 6, x, 0) * 2);
      var ground = surface[x];
      for (var dy = trunk - 1; dy <= trunk + 2; dy++) {
        var reach = dy > trunk ? 1 : 2;
        for (var dx = -reach; dx <= reach; dx++) {
          var corner = Math.abs(dx) === reach && dy === trunk + 2;
          if (!corner && world[x + dx][ground - dy] === AIR) {
            world[x + dx][ground - dy] = blossom ? BLOSSOM : LEAVES;
          }
        }
      }
      for (dy = 1; dy <= trunk; dy++) {
        world[x][ground - dy] = LOG;
      }
      x += 4;
    }
    return world;
  }

  function drawBlock(ink, seed, block, x, y) {
    var shades = SHADES[block];
    var top = TOPS[block];
    var left = x * BLOCK, above = y * BLOCK;
    ink.fillStyle = shades[0];
    ink.fillRect(left, above, BLOCK, BLOCK);
    for (var i = 0; i < 14; i++) {
      var a = random(seed + i, x, y), b = random(seed + i + 50, x, y);
      ink.fillStyle = shades[a < 0.5 ? 1 : 2];
      ink.fillRect(left + Math.floor(a * 97) % BLOCK, above + Math.floor(b * BLOCK), 1, 1);
    }
    if (top) {
      ink.fillStyle = top[0];
      ink.fillRect(left, above, BLOCK, 2);
      for (i = 0; i < BLOCK; i++) {
        var r = random(seed + 90 + i, x, y);
        ink.fillStyle = top[r < 0.4 ? 1 : r < 0.7 ? 2 : 0];
        ink.fillRect(left + i, above + (r < 0.7 ? 0 : 2), 1, 1);
      }
    }
    if (block === COAL || block === COPPER) {
      ink.fillStyle = block === COAL ? "#26282a" : "#d98a5f";
      [[2, 2], [5, 3], [3, 5]].forEach(function (at) {
        ink.fillRect(left + at[0], above + at[1], 2, 1);
        ink.fillRect(left + at[0], above + at[1] + 1, 1, 1);
      });
    }
  }

  function start() {
    var canvas = document.querySelector(".world");
    var form = document.querySelector(".seed");
    if (!canvas || !form || !canvas.getContext) {
      return;
    }
    var sky = canvas.parentNode;
    var ink = canvas.getContext("2d");
    var still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var run = 0;
    form.hidden = false;
    sky.classList.add("has-world");

    function isNight() {
      var chosen = document.documentElement.getAttribute("data-theme");
      return chosen ? chosen === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    }

    function drawSky(seed, night) {
      var width = canvas.width;
      if (night) {
        ink.fillStyle = "#c7d2ee";
        for (var i = 0; i < width / 5; i++) {
          ink.fillRect(Math.floor(random(seed, i, 2) * width), Math.floor(random(seed, i, 3) * canvas.height * 0.6), 1, 1);
        }
      }
      // On narrow screens the text needs the whole sky.
      if (width * SCALE < 1024) {
        return;
      }
      var at = Math.floor(width * 0.62);
      ink.fillStyle = night ? "#dfe5f3" : "#fff3b8";
      ink.fillRect(at, 22, 20, 20);
      ink.fillStyle = night ? "#c3cbdf" : "#ffe27a";
      ink.fillRect(at + 3, 25, 14, 14);
      ink.fillStyle = night ? "rgba(160, 176, 216, 0.22)" : "rgba(255, 255, 255, 0.82)";
      // Clouds keep to the right, clear of the text.
      for (var c = 0; c < width / 110; c++) {
        var x = Math.floor((0.62 + random(seed, c, 4) * 0.4) * width), y = 50 + Math.floor(random(seed, c, 5) * 45);
        ink.fillRect(x, y, 34, 5);
        ink.fillRect(x + 8, y - 4, 17, 4);
      }
    }

    function draw(animate) {
      var current = ++run;
      var seed = seedOf(form.elements.seed.value.trim());
      var night = isNight();
      canvas.width = Math.ceil(sky.clientWidth / SCALE);
      canvas.height = Math.ceil(sky.clientHeight / SCALE);
      var columns = Math.ceil(canvas.width / BLOCK);
      var rows = 18;
      ink.setTransform(1, 0, 0, 1, 0, 0);
      drawSky(seed, night);
      ink.setTransform(1, 0, 0, 1, 0, canvas.height - rows * BLOCK);
      var world = grow(seed, columns, rows);

      function chunk(first) {
        if (current !== run || first >= columns) {
          return;
        }
        for (var x = first; x < Math.min(first + CHUNK, columns); x++) {
          for (var y = 0; y < rows; y++) {
            if (world[x][y] !== AIR) {
              drawBlock(ink, seed, world[x][y], x, y);
              if (night) {
                ink.fillStyle = NIGHT;
                ink.fillRect(x * BLOCK, y * BLOCK, BLOCK, BLOCK);
              }
            }
          }
        }
        if (animate && !still) {
          setTimeout(chunk, CHUNK_MS, first + CHUNK);
        } else {
          chunk(first + CHUNK);
        }
      }
      chunk(0);
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      draw(true);
    });
    document.addEventListener("themechange", function () {
      draw(false);
    });
    var width = sky.clientWidth;
    window.addEventListener("resize", function () {
      if (sky.clientWidth !== width) {
        width = sky.clientWidth;
        draw(false);
      }
    });
    draw(true);
  }

  document.addEventListener("DOMContentLoaded", start);
})();
