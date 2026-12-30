import { run } from '../../examples/tiny-cli/cli.mjs';
const form = document.querySelector('#try-greet');
const input = form?.querySelector('#person');
const result = form?.querySelector('#result');
if (form && input && result) {
    form.addEventListener('submit', event => {
        event.preventDefault();
        result.value = run(['greet', input.value]);
    });
    form.hidden = false;
}
