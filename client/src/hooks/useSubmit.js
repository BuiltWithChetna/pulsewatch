import { useState } from 'react';

const IDLE = { busy: false, error: null, fields: {} };

/**
 * Runs an action from a form or button and keeps track of its progress.
 * `fields` holds the server's validation messages by field name.
 */
export function useSubmit(action) {
  const [state, setState] = useState(IDLE);

  async function submit(event) {
    event?.preventDefault();
    setState({ ...IDLE, busy: true });
    try {
      await action();
      setState(IDLE);
    } catch (error) {
      setState({ busy: false, error, fields: error.fields ?? {} });
    }
  }

  return { ...state, submit };
}
