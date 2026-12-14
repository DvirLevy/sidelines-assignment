const axios = require('axios');

(async () => {
  const url = 'http://localhost:3000/test';

  console.log('Sending two concurrent requests to:', url);

  try {
    const [res1, res2] = await Promise.all([axios.get(url), axios.get(url)]);

    const num1 = res1.data.random;
    const num2 = res2.data.random;

    console.log('Response 1:', num1);
    console.log('Response 2:', num2);
    console.log('Equal:', num1 === num2);

    if (num1 === num2) {
      console.log('Passed: Both responses are equal');
    } else {
      console.log('Failed: Responses are different');
    }
  } catch (err) {
    console.error('Error during request:', err.message);
  }
})();
