// Build-time constants every Orca Custom build defines in main and renderer.
const { productName } = require('./orca-custom-identity.json')

module.exports = {
  ORCA_CUSTOM_BUILD: 'true',
  ORCA_CUSTOM_PRODUCT_NAME: JSON.stringify(productName)
}
