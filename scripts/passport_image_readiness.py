"""Bounded readiness gate for the five authenticated Passport credential images."""

PASSPORT_IMAGES_READY = """() => {
  const images = [...document.querySelectorAll('#realms .passport-card-logo')];
  return images.length === 5 && images.every(image =>
    image.complete && image.naturalWidth > 0
  );
}"""


def wait_for_passport_images(page):
    """Wait for loaded images; a missing, broken or stalled asset fails the audit."""
    page.wait_for_function(PASSPORT_IMAGES_READY, timeout=10_000)
