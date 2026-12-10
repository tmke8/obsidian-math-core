declare module '*.wasm' {
	/** The bytes of the file, which esbuild puts into the bundle (the `binary` loader). */
	const bytes: Uint8Array;
	export default bytes;
}
