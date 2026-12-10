import { crc32, deflateRawSync } from 'node:zlib';

/**
 * Minimal, dependency-free ZIP writer used to package EPUB editions at build time.
 *
 * Entries are written in the order given. An entry with `store: true` is written
 * uncompressed, which EPUB requires for the leading `mimetype` file. The timestamp
 * is fixed per archive so builds are reproducible.
 */
export interface ZipEntry {
	name: string;
	data: string | Uint8Array;
	store?: boolean;
}

function toDosDateTime(date: Date): { time: number; date: number } {
	const year = Math.max(1980, date.getUTCFullYear());
	return {
		time: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | Math.floor(date.getUTCSeconds() / 2),
		date: ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate(),
	};
}

export function createZip(entries: ZipEntry[], modified: Date = new Date('2020-01-01T00:00:00Z')): Uint8Array {
	const { time, date } = toDosDateTime(modified);
	const localParts: Buffer[] = [];
	const centralParts: Buffer[] = [];
	let offset = 0;

	for (const entry of entries) {
		const name = Buffer.from(entry.name, 'utf8');
		const raw = typeof entry.data === 'string' ? Buffer.from(entry.data, 'utf8') : Buffer.from(entry.data);
		const method = entry.store ? 0 : 8;
		const body = entry.store ? raw : deflateRawSync(raw, { level: 9 });
		const checksum = crc32(raw) >>> 0;

		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(20, 4); // version needed
		local.writeUInt16LE(0x0800, 6); // UTF-8 file names
		local.writeUInt16LE(method, 8);
		local.writeUInt16LE(time, 10);
		local.writeUInt16LE(date, 12);
		local.writeUInt32LE(checksum, 14);
		local.writeUInt32LE(body.length, 18);
		local.writeUInt32LE(raw.length, 22);
		local.writeUInt16LE(name.length, 26);
		local.writeUInt16LE(0, 28);

		const central = Buffer.alloc(46);
		central.writeUInt32LE(0x02014b50, 0);
		central.writeUInt16LE(20, 4); // version made by
		central.writeUInt16LE(20, 6); // version needed
		central.writeUInt16LE(0x0800, 8);
		central.writeUInt16LE(method, 10);
		central.writeUInt16LE(time, 12);
		central.writeUInt16LE(date, 14);
		central.writeUInt32LE(checksum, 16);
		central.writeUInt32LE(body.length, 20);
		central.writeUInt32LE(raw.length, 24);
		central.writeUInt16LE(name.length, 28);
		// extra len, comment len, disk no, internal attrs, external attrs = 0
		central.writeUInt32LE(offset, 42);

		localParts.push(local, name, body);
		centralParts.push(central, name);
		offset += local.length + name.length + body.length;
	}

	const centralDir = Buffer.concat(centralParts);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(entries.length, 8);
	end.writeUInt16LE(entries.length, 10);
	end.writeUInt32LE(centralDir.length, 12);
	end.writeUInt32LE(offset, 16);

	return new Uint8Array(Buffer.concat([...localParts, centralDir, end]));
}
