/**
 * Compresses an image File to a WebP base64 Data URL using the browser Canvas API.
 * Reduces file size significantly before uploading.
 *
 * @param {File} file - The image file selected by the user
 * @param {Object} options
 * @param {number} options.maxWidth - Maximum width in pixels (default 1600)
 * @param {number} options.maxHeight - Maximum height in pixels (default 1600)
 * @param {number} options.quality - WebP quality from 0 to 1 (default 0.82)
 * @returns {Promise<string>} Base64 Data URL in WebP format (or original Data URL on fallback)
 */
export const compressImageToWebP = (file, { maxWidth = 1600, maxHeight = 1600, quality = 0.82 } = {}) => {
	return new Promise((resolve, reject) => {
		if (!file) {
			reject(new Error("No file provided"));
			return;
		}

		// Preserve animated GIFs without flattening frames
		if (file.type === "image/gif") {
			const reader = new FileReader();
			reader.onload = () => resolve(reader.result);
			reader.onerror = (err) => reject(err);
			reader.readAsDataURL(file);
			return;
		}

		const reader = new FileReader();
		reader.onerror = (err) => reject(err);
		reader.onload = (event) => {
			const originalDataUrl = event.target.result;
			const img = new Image();

			img.onerror = () => {
				// Fallback to original data URL if image decoding fails
				resolve(originalDataUrl);
			};

			img.onload = () => {
				try {
					let { width, height } = img;

					if (width > maxWidth || height > maxHeight) {
						const ratio = Math.min(maxWidth / width, maxHeight / height);
						width = Math.round(width * ratio);
						height = Math.round(height * ratio);
					}

					const canvas = document.createElement("canvas");
					canvas.width = width;
					canvas.height = height;

					const ctx = canvas.getContext("2d");
					if (!ctx) {
						resolve(originalDataUrl);
						return;
					}

					ctx.drawImage(img, 0, 0, width, height);

					const webpDataUrl = canvas.toDataURL("image/webp", quality);
					// Verify browser actually produced webp
					if (webpDataUrl && webpDataUrl.startsWith("data:image/webp")) {
						resolve(webpDataUrl);
					} else {
						resolve(originalDataUrl);
					}
				} catch {
					resolve(originalDataUrl);
				}
			};

			img.src = originalDataUrl;
		};

		reader.readAsDataURL(file);
	});
};
