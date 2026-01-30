const Typesense = require('typesense');

// Initialize Typesense client
const client = new Typesense.Client({
  nodes: [{
    host: 'localhost',
    port: '8108',
    protocol: 'http'
  }],
  apiKey: 'xyz', // Replace with your bootstrap API key
  connectionTimeoutSeconds: 2
});

// Generate API key
async function generateApiKey() {
  try {
    const key = await client.keys().create({
      'description': 'Admin key.',
      'actions': ['*'],
      'collections': ['*']
    });
    
    console.log('Generated API Key:', key);
    console.log('Key Value:', key.value);
  } catch (error) {
    console.error('Error generating API key:', error);
  }
}

generateApiKey();