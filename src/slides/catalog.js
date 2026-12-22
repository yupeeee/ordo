const catalog = {},
  order = [];

function createSlide(id) {
  return catalog[id].create();
}

export { catalog, createSlide, order };
