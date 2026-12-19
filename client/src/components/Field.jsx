import { useId } from 'react';

/**
 * A labelled form control with an optional hint and error message.
 * `children` is a function that receives the props connecting the control to
 * its label and messages: <Field label="Name">{(props) => <input {...props} />}</Field>
 */
export default function Field({ label, hint, error, children }) {
  const id = useId();
  const messageId = `${id}-message`;
  const message = error ?? hint;

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': message ? messageId : undefined,
      })}
      {message && (
        <p id={messageId} className={error ? 'field-error' : 'hint'}>
          {message}
        </p>
      )}
    </div>
  );
}
