import mongoose from 'mongoose';

/**
 * Applied to every schema, so no response can contain a password hash or
 * Mongoose's internal fields. Models must import mongoose from this file:
 * a global plugin only affects models compiled after it is registered.
 */
mongoose.plugin((schema) => {
  schema.set('toJSON', {
    transform(_doc, json) {
      if (json._id) {
        json.id = json._id.toString();
        delete json._id;
      }
      delete json.__v;
      delete json.passwordHash;
      delete json.tokenVersion;
      delete json.bootstrap;
      return json;
    },
  });
});

export default mongoose;
