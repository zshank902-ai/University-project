const Joi = require("joi");

const signupValidation = async (req, res, next) => {
  const schema = Joi.object({
    name: Joi.string().min(2).max(120).required(),
    email: Joi.string().email().required(),
    password: Joi.string().min(4).max(100).required(),
    phone: Joi.string().pattern(/^\+?\d{7,15}$/).optional().allow("", null),
    address: Joi.string().max(250).optional().allow("", null),
    isAdmin: Joi.boolean().optional(),
  });
  const { error } = schema.validate(req.body);
  if (error) {
    return res.status(400).json({ success: false, message: error.details[0].message, error });
  }
  return next();
};

const loginValidation = async (req, res, next) => {
  const schema = Joi.object({
    email: Joi.string().email().required(),
    password: Joi.string().min(4).max(100).required(),
    expectedRole: Joi.string().valid("customer", "artisan", "admin").optional(),
  });
  const { error } = schema.validate(req.body);
  if (error) {
    return res.status(400).json({ success: false, message: error.details[0].message, error });
  }
  return next();
};

module.exports = { signupValidation, loginValidation };
