// Read the PE resource directory by type and numeric ID. Looking for a byte
// sequence anywhere in an EXE cannot detect swapped IDs or a wrong loader.
const assert = require("node:assert/strict");

function header(buffer) {
  assert.equal(buffer.toString("ascii", 0, 2), "MZ");
  const start = buffer.readUInt32LE(0x3c);
  assert.equal(buffer.readUInt32LE(start), 0x4550);
  const optional = start + 24;
  assert.equal(buffer.readUInt16LE(optional), 0x20b, "Expected PE32+");
  return { start, optional, machine: buffer.readUInt16LE(start + 4) };
}

function readResources(buffer, arch) {
  const { start, optional, machine } = header(buffer);
  assert.equal(
    machine,
    { x64: 0x8664, arm64: 0xaa64 }[arch],
    "Incorrect PE machine for " + arch,
  );
  const u32 = (offset) => buffer.readUInt32LE(offset);
  const u16 = (offset) => buffer.readUInt16LE(offset);
  const first = optional + u16(start + 20);
  function offset(rva) {
    for (let i = 0; i < u16(start + 6); i++) {
      const section = first + i * 40;
      const relative = rva - u32(section + 12);
      if (relative >= 0 && relative < u32(section + 16))
        return u32(section + 20) + relative;
    }
    throw Error("Unmapped resource RVA " + rva);
  }
  const base = offset(u32(optional + 112 + 16));
  const resources = new Map();
  function visit(dir, keys) {
    assert(keys.length <= 2, "Nested PE resource directory");
    const count = u16(dir + 12) + u16(dir + 14);
    for (let i = 0; i < count; i++) {
      const at = dir + 16 + i * 8;
      const key = u32(at);
      const name = base + (key & 0x7fffffff);
      const id =
        key >>> 31
          ? buffer.toString("utf16le", name + 2, name + 2 + u16(name) * 2)
          : key;
      const child = u32(at + 4),
        entry = base + (child & 0x7fffffff);
      if (child >>> 31) visit(entry, [...keys, id]);
      else {
        assert.equal(keys.length, 2, "Resource missing language node");
        const pos = offset(u32(entry)),
          size = u32(entry + 4);
        assert(size > 0 && pos + size <= buffer.length);
        resources.set(keys.join("/"), buffer.subarray(pos, pos + size));
      }
    }
  }
  visit(base, []);
  return { machine, resources };
}
module.exports = { header, readResources };
